// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC3009, IERC5564Announcer} from "./interfaces/IERC3009.sol";

/// @title UnseenPay
/// @notice Pays tUSD8 to a one-time (stealth) address and announces it, in one transaction,
///         using only the payer's signature. Nobody, including the relayer that submits it,
///         can send the money anywhere else.
///
/// How the binding works:
///   The payer signs an EIP-3009 `receiveWithAuthorization` with `to = UnseenPay` and
///       nonce = keccak256(abi.encode(PAY_TAG, stealthAddress, keccak256(ephemeralPubKey), keccak256(metadata)))
///   - tUSD8 only lets `to` (this contract) execute a receive-authorization, so the signature
///     can't be replayed as a bare transfer that skips the announcement.
///   - This contract recomputes the nonce from the arguments it was given. If a relayer swaps
///     the one-time address or the announcement bytes, the nonce changes, the signature no
///     longer matches, and tUSD8 reverts the whole transaction.
///   - The money and the announcement land together or not at all, so a recipient never has
///     funds it can't find, and scanners can ignore announcements from any other caller.
///
/// The contract holds no balance between transactions and has no owner, fee, or upgrade path.
contract UnseenPay {
    error ZeroStealthAddress();
    error BadEphemeralPubKeyLength(uint256 length);
    error EmptyMetadata();
    error TokenTransferFailed();

    /// @notice keccak256("unseen.pay.v1"); domain-separates the payment commitment.
    bytes32 public constant PAY_TAG = keccak256("unseen.pay.v1");

    /// @notice ERC-8441: hybrid ML-KEM-768 + secp256k1 stealth addresses.
    uint256 public constant SCHEME_ID = 3;

    /// @notice ERC-8441 ephemeralPubKey = epk (33) || ML-KEM-768 ciphertext (1088).
    uint256 public constant EPHEMERAL_PUBKEY_LENGTH = 1121;

    IERC3009 public immutable token;
    IERC5564Announcer public immutable announcer;

    constructor(IERC3009 token_, IERC5564Announcer announcer_) {
        token = token_;
        announcer = announcer_;
    }

    /// @notice The EIP-3009 nonce the payer must sign for this payment.
    function commitment(address stealthAddress, bytes calldata ephemeralPubKey, bytes calldata metadata)
        public
        pure
        returns (bytes32)
    {
        return keccak256(abi.encode(PAY_TAG, stealthAddress, keccak256(ephemeralPubKey), keccak256(metadata)));
    }

    /// @notice Move `value` tUSD8 from `from` to `stealthAddress` and announce it under scheme 3.
    /// @dev Anyone may submit; only the payer's signature authorises it.
    function pay(
        address from,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        address stealthAddress,
        bytes calldata ephemeralPubKey,
        bytes calldata metadata,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external {
        if (stealthAddress == address(0)) revert ZeroStealthAddress();
        if (ephemeralPubKey.length != EPHEMERAL_PUBKEY_LENGTH) {
            revert BadEphemeralPubKeyLength(ephemeralPubKey.length);
        }
        if (metadata.length == 0) revert EmptyMetadata();

        bytes32 nonce = commitment(stealthAddress, ephemeralPubKey, metadata);
        token.receiveWithAuthorization(from, address(this), value, validAfter, validBefore, nonce, v, r, s);
        if (!token.transfer(stealthAddress, value)) revert TokenTransferFailed();
        announcer.announce(SCHEME_ID, stealthAddress, ephemeralPubKey, metadata);
    }
}
