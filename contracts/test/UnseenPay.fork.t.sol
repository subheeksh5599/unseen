// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {UnseenPay} from "../src/UnseenPay.sol";
import {ERC5564Announcer} from "../src/ERC5564Announcer.sol";
import {IERC3009, IERC5564Announcer} from "../src/interfaces/IERC3009.sol";
import {AuthHelpers} from "./UnseenPay.t.sol";

interface ITUSD8 is IERC3009 {
    function DOMAIN_SEPARATOR() external view returns (bytes32);
}

/// Runs the payment and withdrawal flows against the real tUSD8 on an Aevum fork.
/// Skipped unless AEVUM_RPC_URL is set:  AEVUM_RPC_URL=https://rpc-test.qday.info forge test --mc Fork
contract UnseenPayForkTest is AuthHelpers {
    ITUSD8 constant TUSD8 = ITUSD8(0x456569838f1d43009A91ebA4263147Afd7233483);
    bytes32 constant LIVE_DOMAIN = 0x7838e6c46f8f9874236c9747d9896552a03d22c7c3e701b198879de2cb658022;

    UnseenPay pay;
    uint256 payerPk = 0xA11CE;
    address payer;
    bool forked;

    function setUp() public {
        string memory url = vm.envOr("AEVUM_RPC_URL", string(""));
        if (bytes(url).length == 0) return;
        vm.createSelectFork(url);
        forked = true;
        ERC5564Announcer announcer = new ERC5564Announcer();
        pay = new UnseenPay(IERC3009(address(TUSD8)), IERC5564Announcer(address(announcer)));
        payer = vm.addr(payerPk);
        deal(address(TUSD8), payer, 100e6);
    }

    function test_fork_liveDomainMatches() public {
        if (!forked) vm.skip(true);
        assertEq(block.chainid, 44005);
        assertEq(TUSD8.DOMAIN_SEPARATOR(), LIVE_DOMAIN);
    }

    function test_fork_payAndSweepWithRealTUSD8() public {
        if (!forked) vm.skip(true);
        address stealth = vm.addr(0x5EC12E7);
        bytes memory epk = _epk(0x33);
        bytes memory md = hex"7c";
        Auth memory a = Auth(payer, address(pay), 10e6, 0, block.timestamp + 1 hours, pay.commitment(stealth, epk, md));
        (uint8 v, bytes32 r, bytes32 s) = _sign(LIVE_DOMAIN, RECEIVE_TH, payerPk, a);

        // swapped destination fails inside the real token
        vm.expectRevert();
        pay.pay(payer, a.value, 0, a.validBefore, address(0xBAD), epk, md, v, r, s);

        // bare front-run of the receive-authorization fails inside the real token
        vm.expectRevert();
        TUSD8.receiveWithAuthorization(a.from, a.to, a.value, a.validAfter, a.validBefore, a.nonce, v, r, s);

        pay.pay(payer, a.value, 0, a.validBefore, stealth, epk, md, v, r, s);
        assertEq(TUSD8.balanceOf(stealth), 10e6);
        assertEq(TUSD8.balanceOf(address(pay)), 0);

        // the one-time address withdraws with zero gas of its own; an edited recipient fails
        address supplier = address(0x5011);
        Auth memory w = Auth(stealth, supplier, 10e6, 0, block.timestamp + 1 hours, keccak256("w1"));
        (v, r, s) = _sign(LIVE_DOMAIN, TRANSFER_TH, 0x5EC12E7, w);
        vm.expectRevert();
        TUSD8.transferWithAuthorization(stealth, address(0xBAD), w.value, 0, w.validBefore, w.nonce, v, r, s);
        TUSD8.transferWithAuthorization(stealth, supplier, w.value, 0, w.validBefore, w.nonce, v, r, s);
        assertEq(TUSD8.balanceOf(supplier), 10e6);
        assertEq(TUSD8.balanceOf(stealth), 0);
        assertEq(stealth.balance, 0, "the one-time address never held gas");
    }
}
