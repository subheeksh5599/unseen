// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {ERC5564Announcer} from "../src/ERC5564Announcer.sol";
import {ERC6538Registry} from "../src/ERC6538Registry.sol";
import {UnseenPay} from "../src/UnseenPay.sol";
import {IERC3009, IERC5564Announcer} from "../src/interfaces/IERC3009.sol";

/// Deploys the announcer, the registry and UnseenPay, then writes deployments/aevum-testnet.json.
///
///   forge script script/Deploy.s.sol --rpc-url $AEVUM_RPC_URL --private-key $DEPLOYER_PRIVATE_KEY \
///     --broadcast --legacy --slow
///
/// TOKEN_ADDRESS defaults to tUSD8 on Aevum testnet.
contract Deploy is Script {
    address constant TUSD8 = 0x456569838f1d43009A91ebA4263147Afd7233483;
    address constant IDENTITY = 0x4Aa5cb072f836ed0Bc7fb69E2861F13862B7Ba6b;

    function run() external {
        address token = vm.envOr("TOKEN_ADDRESS", TUSD8);
        uint256 startBlock = block.number;

        vm.startBroadcast();
        ERC5564Announcer announcer = new ERC5564Announcer();
        ERC6538Registry registry = new ERC6538Registry();
        UnseenPay pay = new UnseenPay(IERC3009(token), IERC5564Announcer(address(announcer)));
        vm.stopBroadcast();

        console2.log("ERC5564Announcer", address(announcer));
        console2.log("ERC6538Registry ", address(registry));
        console2.log("UnseenPay       ", address(pay));

        string memory k = "deployment";
        vm.serializeUint(k, "chainId", block.chainid);
        vm.serializeUint(k, "startBlock", startBlock);
        vm.serializeAddress(k, "token", token);
        vm.serializeAddress(k, "identity", IDENTITY);
        vm.serializeAddress(k, "announcer", address(announcer));
        vm.serializeAddress(k, "registry", address(registry));
        string memory json = vm.serializeAddress(k, "unseenPay", address(pay));
        // Only a real broadcast writes the record; a dry run never leaves addresses that don't exist.
        if (block.chainid == 44005 && vm.isContext(VmSafe.ForgeContext.ScriptBroadcast)) {
            vm.writeJson(json, "./deployments/aevum-testnet.json");
        }
    }
}
