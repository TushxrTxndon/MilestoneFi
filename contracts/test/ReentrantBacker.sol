// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {MilestoneCampaign} from "../MilestoneCampaign.sol";

/// @notice Test-only attacker: when it receives its refund it immediately tries to claim
///         again, hoping to be paid twice before the campaign records the first claim.
contract ReentrantBacker {
    MilestoneCampaign public immutable target;
    uint256 public reentryAttempts;
    bool public reentrySucceeded;

    constructor(address target_) {
        target = MilestoneCampaign(target_);
    }

    function fund() external payable {
        target.contribute{value: msg.value}();
    }

    function attack() external {
        target.claimRefund();
    }

    receive() external payable {
        if (reentryAttempts == 0) {
            reentryAttempts++;
            // swallow the failure so the outer refund still completes and we can inspect the result
            try target.claimRefund() {
                reentrySucceeded = true;
            } catch {}
        }
    }
}
