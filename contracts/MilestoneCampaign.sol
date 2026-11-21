// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title MilestoneCampaign
/// @notice Holds contributor ETH in escrow and releases it to the creator one
///         milestone at a time, only after a contribution-weighted vote approves it.
///         Lifecycle: Fundraising -> Active -> Completed, or -> Refundable.
contract MilestoneCampaign is ReentrancyGuard {
    enum State { Fundraising, Active, Completed, Refundable }
    enum MilestoneStatus { Pending, Voting, Approved, Rejected }

    struct Milestone {
        uint16 bps;              // share of the total raised, in basis points
        MilestoneStatus status;
        bytes32 evidenceHash;    // SHA-256 of the evidence file, computed off-chain
        uint64 votingEnds;
        uint256 yesWeight;
        uint256 noWeight;
        uint256 payout;          // amount actually released (set on approval)
        string title;            // what the creator promised to deliver
        uint64 dueDate;          // when the creator promised to deliver it
    }

    /// @notice What a creator declares per milestone when opening a campaign.
    struct MilestoneInput {
        string title;
        uint16 bps;
        uint64 dueAfter;         // seconds after the fundraising deadline; strictly increasing
    }

    uint16 public constant MAX_POST_LENGTH = 500;

    uint16 public constant BPS = 10_000;

    address public immutable creator;
    string public title;
    string public description;
    uint256 public immutable target;
    uint64 public immutable deadline;
    uint64 public immutable votingPeriod;
    uint16 public immutable quorumBps;

    State public state;
    uint256 public totalRaised;
    uint256 public totalReleased;
    uint256 public currentMilestone;

    uint256 public refundPool;     // snapshot taken once when refunds open
    uint256 public totalRefunded;
    uint256 public backerCount;    // addresses currently holding a contribution

    Milestone[] private _milestones;
    address[] private _contributors;
    mapping(address => uint256) public contributions;
    mapping(address => bool) public refundClaimed;
    mapping(uint256 => mapping(address => bool)) public hasVoted;
    mapping(address => bool) private _listed;

    event Contributed(address indexed contributor, uint256 amount, uint256 totalRaised);
    event FundingSucceeded(uint256 totalRaised);
    event FundingFailed(uint256 totalRaised);
    event EvidenceSubmitted(uint256 indexed milestone, bytes32 evidenceHash, string note, uint64 votingEnds);
    event Voted(uint256 indexed milestone, address indexed voter, bool approve, uint256 weight);
    event MilestoneFinalized(uint256 indexed milestone, bool approved, bool quorumMet, uint256 yesWeight, uint256 noWeight);
    event PayoutReleased(uint256 indexed milestone, address indexed creator, uint256 amount);
    event RefundsEnabled(uint256 refundPool);
    event RefundClaimed(address indexed contributor, uint256 amount);
    event ContributionWithdrawn(address indexed contributor, uint256 amount, uint256 totalRaised);
    event Posted(address indexed author, uint256 indexed milestone, bool fromCreator, string text);

    modifier inState(State s) {
        require(state == s, "Wrong campaign state");
        _;
    }

    constructor(
        address creator_,
        string memory title_,
        string memory description_,
        uint256 target_,
        uint64 deadline_,
        MilestoneInput[] memory milestones_,
        uint64 votingPeriod_,
        uint16 quorumBps_
    ) {
        require(creator_ != address(0), "Creator is zero address");
        require(bytes(title_).length > 0, "Title required");
        require(target_ > 0, "Target must be > 0");
        require(deadline_ > block.timestamp, "Deadline must be in the future");
        require(milestones_.length > 0 && milestones_.length <= 10, "Need 1-10 milestones");
        require(votingPeriod_ > 0, "Voting period must be > 0");
        require(quorumBps_ > 0 && quorumBps_ <= BPS, "Quorum must be 1-10000 bps");

        uint256 sum;
        uint64 prevDue;
        for (uint256 i = 0; i < milestones_.length; i++) {
            MilestoneInput memory mi = milestones_[i];
            require(bytes(mi.title).length > 0, "Milestone title required");
            require(mi.bps > 0, "Milestone share must be > 0");
            require(mi.dueAfter > prevDue, "Due dates must increase");
            prevDue = mi.dueAfter;
            sum += mi.bps;
            _milestones.push(Milestone(mi.bps, MilestoneStatus.Pending, bytes32(0), 0, 0, 0, 0, mi.title, deadline_ + mi.dueAfter));
        }
        require(sum == BPS, "Milestone shares must sum to 10000");

        creator = creator_;
        title = title_;
        description = description_;
        target = target_;
        deadline = deadline_;
        votingPeriod = votingPeriod_;
        quorumBps = quorumBps_;
    }

    // ------------------------------------------------------------------ funding

    function contribute() external payable inState(State.Fundraising) {
        require(block.timestamp < deadline, "Fundraising deadline passed");
        require(msg.value > 0, "Contribution must be > 0");
        require(totalRaised + msg.value <= target, "Contribution exceeds target");

        if (contributions[msg.sender] == 0) {
            backerCount++;
            if (!_listed[msg.sender]) {
                _listed[msg.sender] = true;
                _contributors.push(msg.sender);
            }
        }
        contributions[msg.sender] += msg.value;
        totalRaised += msg.value;
        emit Contributed(msg.sender, msg.value, totalRaised);

        if (totalRaised == target) {
            state = State.Active;
            emit FundingSucceeded(totalRaised);
        }
    }

    /// @notice Take your whole pledge back while fundraising is still open (like cancelling a pledge).
    function withdrawContribution() external nonReentrant inState(State.Fundraising) {
        require(block.timestamp < deadline, "Fundraising deadline passed");
        uint256 amount = contributions[msg.sender];
        require(amount > 0, "Nothing to withdraw");

        contributions[msg.sender] = 0;
        totalRaised -= amount;
        backerCount--;

        (bool ok, ) = msg.sender.call{value: amount}("");
        require(ok, "Withdraw transfer failed");
        emit ContributionWithdrawn(msg.sender, amount, totalRaised);
    }

    /// @notice Anyone can call once the deadline passes without the target being met.
    function finalizeFunding() external inState(State.Fundraising) {
        require(block.timestamp >= deadline, "Deadline not reached");
        emit FundingFailed(totalRaised);
        _enableRefunds();
    }

    // --------------------------------------------------------------- milestones

    function submitEvidence(bytes32 evidenceHash, string calldata note) external inState(State.Active) {
        require(msg.sender == creator, "Only creator");
        require(evidenceHash != bytes32(0), "Empty evidence hash");
        Milestone storage m = _milestones[currentMilestone];
        require(m.status == MilestoneStatus.Pending, "Milestone not pending");

        m.evidenceHash = evidenceHash;
        m.votingEnds = uint64(block.timestamp) + votingPeriod;
        m.status = MilestoneStatus.Voting;
        emit EvidenceSubmitted(currentMilestone, evidenceHash, note, m.votingEnds);
    }

    function vote(bool approve) external inState(State.Active) {
        Milestone storage m = _milestones[currentMilestone];
        require(m.status == MilestoneStatus.Voting, "No vote open");
        require(block.timestamp < m.votingEnds, "Voting window closed");
        uint256 weight = contributions[msg.sender];
        require(weight > 0, "Only contributors can vote");
        require(!hasVoted[currentMilestone][msg.sender], "Already voted");

        hasVoted[currentMilestone][msg.sender] = true;
        if (approve) m.yesWeight += weight;
        else m.noWeight += weight;
        emit Voted(currentMilestone, msg.sender, approve, weight);
    }

    /// @notice Anyone can settle the vote once its window has closed.
    function finalizeMilestone() external nonReentrant inState(State.Active) {
        uint256 idx = currentMilestone;
        Milestone storage m = _milestones[idx];
        require(m.status == MilestoneStatus.Voting, "No vote open");
        require(block.timestamp >= m.votingEnds, "Voting still open");

        bool quorumMet = (m.yesWeight + m.noWeight) * BPS >= uint256(quorumBps) * totalRaised;
        bool approved = quorumMet && m.yesWeight > m.noWeight;
        emit MilestoneFinalized(idx, approved, quorumMet, m.yesWeight, m.noWeight);

        if (!approved) {
            m.status = MilestoneStatus.Rejected;
            _enableRefunds();
            return;
        }

        // effects
        bool last = idx == _milestones.length - 1;
        uint256 amount = last ? totalRaised - totalReleased : (totalRaised * m.bps) / BPS;
        m.status = MilestoneStatus.Approved;
        m.payout = amount;
        totalReleased += amount;
        if (last) state = State.Completed;
        else currentMilestone = idx + 1;

        // interaction
        (bool ok, ) = creator.call{value: amount}("");
        require(ok, "Payout transfer failed");
        emit PayoutReleased(idx, creator, amount);
    }

    // --------------------------------------------------------------- discussion

    /// @notice Creator updates and backer comments, kept in the event log. Only the creator
    ///         and current backers can post, so the feed can't be spammed by outsiders.
    function post(string calldata text) external {
        bool fromCreator = msg.sender == creator;
        require(fromCreator || contributions[msg.sender] > 0, "Only the creator or backers can post");
        require(bytes(text).length > 0 && bytes(text).length <= MAX_POST_LENGTH, "Post must be 1-500 bytes");
        emit Posted(msg.sender, currentMilestone, fromCreator, text);
    }

    // ------------------------------------------------------------------ refunds

    function claimRefund() external nonReentrant inState(State.Refundable) {
        uint256 contributed = contributions[msg.sender];
        require(contributed > 0, "Nothing to refund");
        require(!refundClaimed[msg.sender], "Refund already claimed");

        uint256 amount = (refundPool * contributed) / totalRaised;
        refundClaimed[msg.sender] = true;
        totalRefunded += amount;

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

    function refundOf(address who) external view returns (uint256) {
        if (state != State.Refundable || refundClaimed[who] || totalRaised == 0) return 0;
        return (refundPool * contributions[who]) / totalRaised;
    }

    /// @notice Wei that stays in the contract because of integer rounding (only meaningful
    ///         once every contributor has claimed).
    function refundDust() external view returns (uint256) {
        return refundPool - totalRefunded;
    }

    function milestoneCount() external view returns (uint256) {
        return _milestones.length;
    }

    function getMilestones() external view returns (Milestone[] memory) {
        return _milestones;
    }

    function getContributors() external view returns (address[] memory) {
        return _contributors;
    }

    /// @notice One call for the frontend to read everything it needs about the campaign.
    function getSummary()
        external
        view
        returns (
            address creator_,
            string memory title_,
            string memory description_,
            uint256 target_,
            uint64 deadline_,
            uint64 votingPeriod_,
            uint16 quorumBps_,
            State state_,
            uint256 totalRaised_,
            uint256 totalReleased_,
            uint256 currentMilestone_,
            uint256 refundPool_,
            uint256 totalRefunded_,
            uint256 balance_,
            uint256 contributorCount_
        )
    {
        return (
            creator, title, description, target, deadline, votingPeriod, quorumBps, state,
            totalRaised, totalReleased, currentMilestone, refundPool, totalRefunded,
            address(this).balance, backerCount
        );
    }
}
