// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {ERC6538Registry} from "../src/ERC6538Registry.sol";
import {ERC5564Announcer} from "../src/ERC5564Announcer.sol";

contract ERC6538RegistryTest is Test {
    event StealthMetaAddressSet(address indexed registrant, uint256 indexed schemeId, bytes stealthMetaAddress);
    event NonceIncremented(address indexed registrant, uint256 newNonce);

    ERC6538Registry registry;
    uint256 alicePk = 0xA11CE;
    address alice;
    bytes meta;

    function setUp() public {
        registry = new ERC6538Registry();
        alice = vm.addr(alicePk);
        meta = new bytes(1250);
        meta[0] = 0x03;
        meta[33] = 0x02;
        meta[1249] = 0xee;
    }

    function _sig(uint256 pk, uint256 schemeId, bytes memory m, uint256 nonce) internal view returns (bytes memory) {
        bytes32 digest = keccak256(
            abi.encodePacked(
                "\x19\x01",
                registry.DOMAIN_SEPARATOR(),
                keccak256(abi.encode(registry.ERC6538REGISTRY_ENTRY_TYPE_HASH(), schemeId, keccak256(m), nonce))
            )
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }

    function test_registerKeys_storesTheFull1250ByteMetaAddress() public {
        vm.expectEmit(true, true, false, true);
        emit StealthMetaAddressSet(alice, 3, meta);
        vm.prank(alice);
        registry.registerKeys(3, meta);
        assertEq(registry.stealthMetaAddressOf(alice, 3), meta);
        assertEq(registry.stealthMetaAddressOf(alice, 1).length, 0);
    }

    function test_registerKeysOnBehalf_letsARelayerPayTheGas() public {
        bytes memory sig = _sig(alicePk, 3, meta, 0);
        vm.prank(address(0xBEEF));
        registry.registerKeysOnBehalf(alice, 3, sig, meta);
        assertEq(registry.stealthMetaAddressOf(alice, 3), meta);
        assertEq(registry.nonceOf(alice), 1);
    }

    function test_registerKeysOnBehalf_rejectsReplay() public {
        bytes memory sig = _sig(alicePk, 3, meta, 0);
        registry.registerKeysOnBehalf(alice, 3, sig, meta);
        vm.expectRevert(ERC6538Registry.ERC6538Registry__InvalidSignature.selector);
        registry.registerKeysOnBehalf(alice, 3, sig, meta);
    }

    function test_registerKeysOnBehalf_rejectsASwappedMetaAddress() public {
        bytes memory sig = _sig(alicePk, 3, meta, 0);
        bytes memory other = bytes.concat(meta);
        other[1249] = 0x01;
        vm.expectRevert(ERC6538Registry.ERC6538Registry__InvalidSignature.selector);
        registry.registerKeysOnBehalf(alice, 3, sig, other);
    }

    function test_registerKeysOnBehalf_rejectsTheWrongSigner() public {
        bytes memory sig = _sig(0xB0B, 3, meta, 0);
        vm.expectRevert(ERC6538Registry.ERC6538Registry__InvalidSignature.selector);
        registry.registerKeysOnBehalf(alice, 3, sig, meta);
    }

    function test_registerKeysOnBehalf_rejectsHighS() public {
        bytes memory sig = _sig(alicePk, 3, meta, 0);
        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r := mload(add(sig, 0x20))
            s := mload(add(sig, 0x40))
            v := byte(0, mload(add(sig, 0x60)))
        }
        uint256 n = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141;
        bytes memory malleated = abi.encodePacked(r, bytes32(n - uint256(s)), v == 27 ? uint8(28) : uint8(27));
        vm.expectRevert(ERC6538Registry.ERC6538Registry__InvalidSignature.selector);
        registry.registerKeysOnBehalf(alice, 3, malleated, meta);
    }

    function test_incrementNonce_cancelsAnOutstandingSignature() public {
        bytes memory sig = _sig(alicePk, 3, meta, 0);
        vm.expectEmit(true, false, false, true);
        emit NonceIncremented(alice, 1);
        vm.prank(alice);
        registry.incrementNonce();
        vm.expectRevert(ERC6538Registry.ERC6538Registry__InvalidSignature.selector);
        registry.registerKeysOnBehalf(alice, 3, sig, meta);
    }

    function test_domainSeparator_followsERC6538() public view {
        bytes32 expected = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("ERC6538Registry"),
                keccak256("1.0"),
                block.chainid,
                address(registry)
            )
        );
        assertEq(registry.DOMAIN_SEPARATOR(), expected);
    }
}

contract ERC5564AnnouncerTest is Test {
    event Announcement(
        uint256 indexed schemeId,
        address indexed stealthAddress,
        address indexed caller,
        bytes ephemeralPubKey,
        bytes metadata
    );

    function test_announce_recordsTheCaller() public {
        ERC5564Announcer a = new ERC5564Announcer();
        vm.expectEmit(true, true, true, true);
        emit Announcement(3, address(0x5EA1), address(this), hex"02aa", hex"7c");
        a.announce(3, address(0x5EA1), hex"02aa", hex"7c");
    }
}
