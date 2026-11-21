// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {MilestoneCampaign} from "./MilestoneCampaign.sol";

/// @title CampaignFactory
/// @notice Deploys one isolated MilestoneCampaign escrow per request and keeps a registry.
contract CampaignFactory {
    address[] private _campaigns;
    mapping(address => address[]) private _byCreator;

    event CampaignCreated(
        address indexed campaign,
        address indexed creator,
        string title,
        uint256 target,
        uint64 deadline,
        uint256 milestoneCount
    );

    /// @param duration seconds from now until the fundraising deadline
    function createCampaign(
        string calldata title,
        string calldata description,
        uint256 target,
        uint64 duration,
        MilestoneCampaign.MilestoneInput[] calldata milestones,
        uint64 votingPeriod,
        uint16 quorumBps
    ) external returns (address) {
        require(duration > 0, "Duration must be > 0");
        // Remaining input checks (target, shares sum to 10000, titles, due dates, quorum, ...) are enforced
        // by the campaign constructor so a campaign can never exist with bad parameters.
        uint64 deadline = uint64(block.timestamp) + duration;
        MilestoneCampaign c = new MilestoneCampaign(
            msg.sender, title, description, target, deadline, milestones, votingPeriod, quorumBps
        );
        _campaigns.push(address(c));
        _byCreator[msg.sender].push(address(c));
        emit CampaignCreated(address(c), msg.sender, title, target, deadline, milestones.length);
        return address(c);
    }

    function getCampaigns() external view returns (address[] memory) {
        return _campaigns;
    }

    function getCampaignsByCreator(address creator) external view returns (address[] memory) {
        return _byCreator[creator];
    }

    function campaignCount() external view returns (uint256) {
        return _campaigns.length;
    }
}
