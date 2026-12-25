// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface IERC20 {
    function transferFrom(address from, address to, uint256 value) external returns (bool);
}

/// @notice Sends the caller's tokens to many wallets in one transaction, for
/// the airdrops. It has no owner, no storage and holds nothing: it can only
/// move tokens the caller approved it for, out of the caller's own balance.
/// If any single transfer fails, the whole batch reverts.
contract Disperse {
    error LengthMismatch();
    error TransferFailed(address to);

    function disperseToken(address token, address[] calldata to, uint256[] calldata amounts) external {
        if (to.length != amounts.length) revert LengthMismatch();
        for (uint256 i = 0; i < to.length; ++i) {
            if (!IERC20(token).transferFrom(msg.sender, to[i], amounts[i])) revert TransferFailed(to[i]);
        }
    }
}
