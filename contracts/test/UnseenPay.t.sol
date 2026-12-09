// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test, Vm} from "forge-std/Test.sol";
import {UnseenPay} from "../src/UnseenPay.sol";
import {ERC5564Announcer} from "../src/ERC5564Announcer.sol";
import {IERC3009, IERC5564Announcer} from "../src/interfaces/IERC3009.sol";
import {MockTUSD8} from "./mocks/MockTUSD8.sol";

/// Shared helpers: sign EIP-3009 authorizations the same way the TypeScript client does.
abstract contract AuthHelpers is Test {
    bytes32 constant TRANSFER_TH = keccak256(
        "TransferWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)"
    );
    bytes32 constant RECEIVE_TH = keccak256(
        "ReceiveWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)"
    );

    struct Auth {
        address from;
        address to;
        uint256 value;
        uint256 validAfter;
        uint256 validBefore;
        bytes32 nonce;
    }

    function _sign(bytes32 domainSeparator, bytes32 typeHash, uint256 pk, Auth memory a)
        internal
        pure
        returns (uint8 v, bytes32 r, bytes32 s)
    {
        bytes32 digest = keccak256(
            abi.encodePacked(
                "\x19\x01",
                domainSeparator,
                keccak256(abi.encode(typeHash, a.from, a.to, a.value, a.validAfter, a.validBefore, a.nonce))
            )
        );
        return vm.sign(pk, digest);
    }

    function _epk(uint8 fill) internal pure returns (bytes memory e) {
        e = new bytes(1121);
        e[0] = 0x02;
        for (uint256 i = 1; i < e.length; i++) {
            e[i] = bytes1(fill);
        }
    }
}

contract UnseenPayTest is AuthHelpers {
    event Announcement(
        uint256 indexed schemeId,
        address indexed stealthAddress,
        address indexed caller,
        bytes ephemeralPubKey,
        bytes metadata
    );

    MockTUSD8 token;
    ERC5564Announcer announcer;
    UnseenPay pay;

    uint256 payerPk = 0xA11CE;
    address payer;
    address stealth = address(0x5EA1);
    address relayer = address(0xBEEF);
    bytes epk;
    bytes metadata = hex"7c";

    function setUp() public {
        token = new MockTUSD8();
        announcer = new ERC5564Announcer();
        pay = new UnseenPay(IERC3009(address(token)), IERC5564Announcer(address(announcer)));
        payer = vm.addr(payerPk);
        token.mint(payer, 1_000e6);
        epk = _epk(0x11);
        vm.warp(1_800_000_000);
    }

    function _payAuth(uint256 value, address stealth_, bytes memory epk_, bytes memory md)
        internal
        view
        returns (Auth memory a)
    {
        a = Auth({
            from: payer,
            to: address(pay),
            value: value,
            validAfter: 0,
            validBefore: block.timestamp + 1 hours,
            nonce: pay.commitment(stealth_, epk_, md)
        });
    }

    function _submit(Auth memory a, address stealth_, bytes memory epk_, bytes memory md, uint8 v, bytes32 r, bytes32 s)
        internal
    {
        vm.prank(relayer);
        pay.pay(a.from, a.value, a.validAfter, a.validBefore, stealth_, epk_, md, v, r, s);
    }

    function test_pay_movesFundsAndAnnouncesInOneTransaction() public {
        Auth memory a = _payAuth(25e6, stealth, epk, metadata);
        (uint8 v, bytes32 r, bytes32 s) = _sign(token.DOMAIN_SEPARATOR(), RECEIVE_TH, payerPk, a);

        vm.expectEmit(true, true, true, true, address(announcer));
        emit Announcement(3, stealth, address(pay), epk, metadata);
        _submit(a, stealth, epk, metadata, v, r, s);

        assertEq(token.balanceOf(stealth), 25e6);
        assertEq(token.balanceOf(payer), 975e6);
        assertEq(token.balanceOf(address(pay)), 0, "router never keeps a balance");
        assertTrue(token.authorizationState(payer, a.nonce));
    }

    function test_pay_relayerCannotRedirectToAnotherAddress() public {
        Auth memory a = _payAuth(25e6, stealth, epk, metadata);
        (uint8 v, bytes32 r, bytes32 s) = _sign(token.DOMAIN_SEPARATOR(), RECEIVE_TH, payerPk, a);
        address thief = address(0xBAD);
        vm.expectRevert(bytes("FiatTokenV2: invalid signature"));
        _submit(a, thief, epk, metadata, v, r, s);
        assertEq(token.balanceOf(thief), 0);
    }

    function test_pay_relayerCannotSwapTheAnnouncement() public {
        Auth memory a = _payAuth(25e6, stealth, epk, metadata);
        (uint8 v, bytes32 r, bytes32 s) = _sign(token.DOMAIN_SEPARATOR(), RECEIVE_TH, payerPk, a);
        vm.expectRevert(bytes("FiatTokenV2: invalid signature"));
        _submit(a, stealth, _epk(0x22), metadata, v, r, s);
        vm.expectRevert(bytes("FiatTokenV2: invalid signature"));
        _submit(a, stealth, epk, hex"7d", v, r, s);
    }

    function test_pay_relayerCannotChangeTheAmount() public {
        Auth memory a = _payAuth(25e6, stealth, epk, metadata);
        (uint8 v, bytes32 r, bytes32 s) = _sign(token.DOMAIN_SEPARATOR(), RECEIVE_TH, payerPk, a);
        a.value = 26e6;
        vm.expectRevert(bytes("FiatTokenV2: invalid signature"));
        _submit(a, stealth, epk, metadata, v, r, s);
    }

    function test_pay_cannotBeFrontRunAsABareTransfer() public {
        Auth memory a = _payAuth(25e6, stealth, epk, metadata);
        (uint8 v, bytes32 r, bytes32 s) = _sign(token.DOMAIN_SEPARATOR(), RECEIVE_TH, payerPk, a);
        // An observer copies the signature and calls the token directly, hoping to move the
        // money without the announcement. tUSD8 only lets `to` (UnseenPay) do that.
        vm.prank(relayer);
        vm.expectRevert(bytes("FiatTokenV2: caller must be the payee"));
        token.receiveWithAuthorization(a.from, a.to, a.value, a.validAfter, a.validBefore, a.nonce, v, r, s);
    }

    function test_pay_replayIsRejected() public {
        Auth memory a = _payAuth(25e6, stealth, epk, metadata);
        (uint8 v, bytes32 r, bytes32 s) = _sign(token.DOMAIN_SEPARATOR(), RECEIVE_TH, payerPk, a);
        _submit(a, stealth, epk, metadata, v, r, s);
        vm.expectRevert(bytes("FiatTokenV2: authorization is used or canceled"));
        _submit(a, stealth, epk, metadata, v, r, s);
    }

    function test_pay_expiredAuthorizationIsRejected() public {
        Auth memory a = _payAuth(25e6, stealth, epk, metadata);
        (uint8 v, bytes32 r, bytes32 s) = _sign(token.DOMAIN_SEPARATOR(), RECEIVE_TH, payerPk, a);
        vm.warp(a.validBefore);
        vm.expectRevert(bytes("FiatTokenV2: authorization is expired"));
        _submit(a, stealth, epk, metadata, v, r, s);
    }

    function test_pay_rejectsMalformedAnnouncements() public {
        Auth memory a = _payAuth(1e6, stealth, epk, metadata);
        vm.expectRevert(UnseenPay.ZeroStealthAddress.selector);
        pay.pay(a.from, a.value, 0, a.validBefore, address(0), epk, metadata, 27, bytes32(0), bytes32(0));
        vm.expectRevert(abi.encodeWithSelector(UnseenPay.BadEphemeralPubKeyLength.selector, 33));
        pay.pay(a.from, a.value, 0, a.validBefore, stealth, new bytes(33), metadata, 27, bytes32(0), bytes32(0));
        vm.expectRevert(UnseenPay.EmptyMetadata.selector);
        pay.pay(a.from, a.value, 0, a.validBefore, stealth, epk, "", 27, bytes32(0), bytes32(0));
    }

    function test_commitment_matchesTheClientFormula() public view {
        bytes32 expected = keccak256(
            abi.encode(keccak256("unseen.pay.v1"), stealth, keccak256(epk), keccak256(metadata))
        );
        assertEq(pay.commitment(stealth, epk, metadata), expected);
        assertEq(pay.PAY_TAG(), keccak256("unseen.pay.v1"));
    }

    function testFuzz_commitment_bindsTheAddress(address a, address b) public view {
        vm.assume(a != b);
        assertTrue(pay.commitment(a, epk, metadata) != pay.commitment(b, epk, metadata));
    }

    // ---------------------------------------------------------------- withdrawal from a one-time address

    function test_sweep_editedRecipientIsRejectedByTheToken() public {
        uint256 stealthPk = 0x5EC12E7;
        address oneTime = vm.addr(stealthPk);
        token.mint(oneTime, 40e6);
        address supplier = address(0x5011);
        Auth memory a = Auth(oneTime, supplier, 40e6, 0, block.timestamp + 1 hours, keccak256("sweep-1"));
        (uint8 v, bytes32 r, bytes32 s) = _sign(token.DOMAIN_SEPARATOR(), TRANSFER_TH, stealthPk, a);

        // A compromised relayer swaps the recipient: the signature no longer matches.
        vm.prank(relayer);
        vm.expectRevert(bytes("FiatTokenV2: invalid signature"));
        token.transferWithAuthorization(oneTime, relayer, a.value, a.validAfter, a.validBefore, a.nonce, v, r, s);

        // The honest submission goes through, and the one-time address holds nothing afterwards.
        vm.prank(relayer);
        token.transferWithAuthorization(oneTime, supplier, a.value, a.validAfter, a.validBefore, a.nonce, v, r, s);
        assertEq(token.balanceOf(supplier), 40e6);
        assertEq(token.balanceOf(oneTime), 0);
    }
}
