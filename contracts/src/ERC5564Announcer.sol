// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title ERC5564Announcer
/// @notice The ERC-5564 announcement log. Anyone can announce; scanners decide what to trust.
///         Unseen's scanners only process announcements whose `caller` is UnseenPay, because
///         UnseenPay announces only when tUSD8 actually moved to the announced address.
/// @dev Interface and event exactly as specified in ERC-5564 (https://eips.ethereum.org/EIPS/eip-5564).
contract ERC5564Announcer {
    event Announcement(
        uint256 indexed schemeId,
        address indexed stealthAddress,
        address indexed caller,
        bytes ephemeralPubKey,
        bytes metadata
    );

    function announce(
        uint256 schemeId,
        address stealthAddress,
        bytes memory ephemeralPubKey,
        bytes memory metadata
    ) external {
        emit Announcement(schemeId, stealthAddress, msg.sender, ephemeralPubKey, metadata);
    }
}
