// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {MilestoneCampaign} from "./MilestoneCampaign.sol";

/// @title CampaignFactory
/// @notice Deploys a separate MilestoneCampaign contract for every campaign and keeps a list of them.
///         One contract per campaign means each campaign's money is kept apart.
contract CampaignFactory {
    address[] public campaigns;

    event CampaignCreated(address indexed campaign, address indexed creator);

    function createCampaign(
        string calldata title,
        string calldata description,
        uint256 goal,
        uint256 duration,
        string[] calldata milestoneTitles,
        uint8[] calldata milestonePercents,
        uint256 votingPeriod,
        uint256 quorumPercent
    ) external returns (address) {
        // All input checks happen in the campaign's constructor.
        MilestoneCampaign c = new MilestoneCampaign(
            msg.sender, title, description, goal, duration,
            milestoneTitles, milestonePercents, votingPeriod, quorumPercent
        );
        campaigns.push(address(c));
        emit CampaignCreated(address(c), msg.sender);
        return address(c);
    }

    function getCampaigns() external view returns (address[] memory) {
        return campaigns;
    }
}
