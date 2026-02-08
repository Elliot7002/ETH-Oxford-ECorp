// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
// Ownable is removed so anyone can mint
contract TestToken is ERC20 {
    constructor() ERC20("Game Token", "GAME") {}

    // Public faucet: Anyone can call this to get free game money
    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}