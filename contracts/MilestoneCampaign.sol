// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title MilestoneCampaign
/// @notice One crowdfunding campaign. Backers' ETH is held here (escrow) and paid to the
///         creator one milestone at a time, only after backers vote to approve it.
///
///         Fundraising --goal reached--> Active --last milestone approved--> Completed
///              |                            |
///              | deadline missed            | a milestone is rejected
///              +--------> Refundable <------+
contract MilestoneCampaign is ReentrancyGuard {
    enum State { Fundraising, Active, Completed, Refundable }
    enum Status { Pending, Voting, Approved, Rejected }

    struct Milestone {
        string title;          // what the creator promises to deliver
        uint8 percent;         // share of the money raised paid out for this milestone
        Status status;
        bytes32 evidenceHash;  // SHA-256 of the proof file (the file itself stays off-chain)
        uint256 votingEnds;    // timestamp when voting closes
        uint256 yesVotes;      // votes are weighted by how much ETH each backer gave
        uint256 noVotes;
    }

    // ---- campaign settings (fixed when the campaign is created)
    address public creator;
    string public title;
    string public description;
    uint256 public goal;            // ETH goal, in wei
    uint256 public deadline;        // fundraising ends at this timestamp
    uint256 public votingPeriod;    // how long each milestone vote lasts, in seconds
    uint256 public quorumPercent;   // % of raised ETH that must vote for a result to count

    // ---- campaign progress
    State public state;
    uint256 public totalRaised;
    uint256 public totalReleased;   // ETH already paid to the creator
    uint256 public currentMilestone;
    uint256 public refundPool;      // ETH left for backers once refunds open

    Milestone[] public milestones;
    mapping(address => uint256) public contributions;
    mapping(uint256 => mapping(address => bool)) public hasVoted; // milestone => backer => voted?

    event Contributed(address indexed backer, uint256 amount);
    event FundingSucceeded(uint256 totalRaised);
    event EvidenceSubmitted(uint256 indexed milestone, bytes32 evidenceHash);
    event Voted(uint256 indexed milestone, address indexed backer, bool approve, uint256 weight);
    event MilestoneFinalized(uint256 indexed milestone, bool approved, uint256 payout);
    event RefundsEnabled(uint256 refundPool);
    event RefundClaimed(address indexed backer, uint256 amount);

    modifier inState(State s) {
        require(state == s, "Wrong campaign state");
        _;
    }

    constructor(
        address _creator,
        string memory _title,
        string memory _description,
        uint256 _goal,
        uint256 _duration,
        string[] memory _milestoneTitles,
        uint8[] memory _milestonePercents,
        uint256 _votingPeriod,
        uint256 _quorumPercent
    ) {
        require(bytes(_title).length > 0, "Title required");
        require(_goal > 0, "Goal must be > 0");
        require(_duration > 0, "Duration must be > 0");
        require(_votingPeriod > 0, "Voting period must be > 0");
        require(_quorumPercent > 0 && _quorumPercent <= 100, "Quorum must be 1-100");
        require(_milestoneTitles.length == _milestonePercents.length, "Titles and percents differ in length");
        require(_milestoneTitles.length > 0 && _milestoneTitles.length <= 10, "Need 1-10 milestones");

        uint256 sum = 0;
        for (uint256 i = 0; i < _milestoneTitles.length; i++) {
            require(bytes(_milestoneTitles[i]).length > 0, "Milestone title required");
            require(_milestonePercents[i] > 0, "Milestone percent must be > 0");
            sum += _milestonePercents[i];
            milestones.push(Milestone(_milestoneTitles[i], _milestonePercents[i], Status.Pending, 0, 0, 0, 0));
        }
        require(sum == 100, "Milestone percents must add up to 100");

        creator = _creator;
        title = _title;
        description = _description;
        goal = _goal;
        deadline = block.timestamp + _duration;
        votingPeriod = _votingPeriod;
        quorumPercent = _quorumPercent;
    }

    // ------------------------------------------------------------------ funding

    /// @notice Back the campaign. The ETH stays in this contract, not with the creator.
    function contribute() external payable inState(State.Fundraising) {
        require(block.timestamp < deadline, "Fundraising deadline passed");
        require(msg.value > 0, "Contribution must be > 0");
        require(totalRaised + msg.value <= goal, "Contribution exceeds goal");

        contributions[msg.sender] += msg.value;
        totalRaised += msg.value;
        emit Contributed(msg.sender, msg.value);

        if (totalRaised == goal) {
            state = State.Active;
            emit FundingSucceeded(totalRaised);
        }
    }

    /// @notice Anyone can call this after the deadline if the goal was not reached.
    function finalizeFunding() external inState(State.Fundraising) {
        require(block.timestamp >= deadline, "Deadline not reached");
        _enableRefunds();
    }

    // --------------------------------------------------------------- milestones

    /// @notice The creator submits the hash of the proof file, which opens the vote.
    function submitEvidence(bytes32 evidenceHash) external inState(State.Active) {
        require(msg.sender == creator, "Only creator");
        require(evidenceHash != bytes32(0), "Empty evidence hash");
        Milestone storage m = milestones[currentMilestone];
        require(m.status == Status.Pending, "Milestone not pending");

        m.evidenceHash = evidenceHash;
        m.votingEnds = block.timestamp + votingPeriod;
        m.status = Status.Voting;
        emit EvidenceSubmitted(currentMilestone, evidenceHash);
    }

    /// @notice Backers vote once per milestone. A vote's weight is the ETH they contributed.
    function vote(bool approve) external inState(State.Active) {
        Milestone storage m = milestones[currentMilestone];
        require(m.status == Status.Voting, "No vote open");
        require(block.timestamp < m.votingEnds, "Voting window closed");
        uint256 weight = contributions[msg.sender];
        require(weight > 0, "Only contributors can vote");
        require(!hasVoted[currentMilestone][msg.sender], "Already voted");

        hasVoted[currentMilestone][msg.sender] = true;
        if (approve) m.yesVotes += weight;
        else m.noVotes += weight;
        emit Voted(currentMilestone, msg.sender, approve, weight);
    }

    /// @notice Anyone can count the votes once voting has closed.
    ///         Approved = enough backers voted (quorum) AND more yes than no.
    function finalizeMilestone() external nonReentrant inState(State.Active) {
        uint256 index = currentMilestone;
        Milestone storage m = milestones[index];
        require(m.status == Status.Voting, "No vote open");
        require(block.timestamp >= m.votingEnds, "Voting still open");

        bool quorumMet = (m.yesVotes + m.noVotes) * 100 >= quorumPercent * totalRaised;
        bool approved = quorumMet && m.yesVotes > m.noVotes;

        if (!approved) {
            m.status = Status.Rejected;
            emit MilestoneFinalized(index, false, 0);
            _enableRefunds();
            return;
        }

        // The last milestone gets whatever is left, so rounding never leaves ETH stuck.
        bool isLast = index == milestones.length - 1;
        uint256 payout = isLast ? totalRaised - totalReleased : (totalRaised * m.percent) / 100;

        // Update state BEFORE sending ETH (checks-effects-interactions).
        m.status = Status.Approved;
        totalReleased += payout;
        if (isLast) state = State.Completed;
        else currentMilestone = index + 1;

        (bool ok, ) = creator.call{value: payout}("");
        require(ok, "Payout transfer failed");
        emit MilestoneFinalized(index, true, payout);
    }

    // ------------------------------------------------------------------ refunds

    /// @notice Each backer gets back their share of whatever ETH was never paid out.
    function claimRefund() external nonReentrant inState(State.Refundable) {
        uint256 contributed = contributions[msg.sender];
        require(contributed > 0, "Nothing to refund");

        uint256 amount = (refundPool * contributed) / totalRaised;
        contributions[msg.sender] = 0; // set to zero BEFORE sending, so it can't be claimed twice

        (bool ok, ) = msg.sender.call{value: amount}("");
        require(ok, "Refund transfer failed");
        emit RefundClaimed(msg.sender, amount);
    }

    function _enableRefunds() private {
        state = State.Refundable;
        refundPool = totalRaised - totalReleased;
        emit RefundsEnabled(refundPool);
    }

    // -------------------------------------------------------------------- views

    function getMilestones() external view returns (Milestone[] memory) {
        return milestones;
    }
}
