// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

contract Cards is ERC1155, Ownable {
    // Roles
    address public shop; // can mint
    address public games; // can burn (when played)

    modifier onlyShop() {
        require(msg.sender == shop, "only shop");
        _;
    }

    modifier onlyGames() {
        require(msg.sender == games, "only games");
        _;
    }

    // Card IDs
    uint256 public constant ACC_A = 0;
    uint256 public constant ACC_B = 1;
    uint256 public constant ACC_C = 2;

    uint256 public constant SABOTAGE   = 10;
    uint256 public constant REVERSAL   = 11;
    uint256 public constant BEACON     = 12;
    uint256 public constant RELATIONAL = 13;

    // Rare accumulator IDs (resource-specific)
    uint256 public constant RARE_A = 20;
    uint256 public constant RARE_B = 21;
    uint256 public constant RARE_C = 22;

    // Metadata
    mapping(uint256 => bool) public isTradeable;
    mapping(uint256 => bool) public isRare;

    // Debug/enumeration support: known IDs list
    uint256[] public knownIds;

    constructor(string memory uri_) ERC1155(uri_) {
        knownIds.push(ACC_A);
        knownIds.push(ACC_B);
        knownIds.push(ACC_C);
        knownIds.push(SABOTAGE);
        knownIds.push(REVERSAL);
        knownIds.push(BEACON);
        knownIds.push(RELATIONAL);
        knownIds.push(RARE_A);
        knownIds.push(RARE_B);
        knownIds.push(RARE_C);
    }

    // Admin wiring
    function setShop(address _shop) external onlyOwner {
        require(_shop != address(0), "shop zero");
        shop = _shop;
    }

    function setGames(address _games) external onlyOwner {
        require(_games != address(0), "games zero");
        games = _games;
    }

    function setTradeable(uint256 id, bool v) external onlyOwner {
        isTradeable[id] = v;
    }

    function setRare(uint256 id, bool v) external onlyOwner {
        isRare[id] = v;
    }

    function addKnownId(uint256 id) external onlyOwner {
        knownIds.push(id);
    }

    // Enumerate balances for known IDs (debug-friendly)
    function getOwnedCards(address owner)
        external
        view
        returns (uint256[] memory ids, uint256[] memory bals)
    {
        uint256 n = knownIds.length;
        ids = new uint256[](n);
        bals = new uint256[](n);
        for (uint256 i = 0; i < n; i++) {
            uint256 id = knownIds[i];
            ids[i] = id;
            bals[i] = balanceOf(owner, id);
        }
    }

    // Minting (shop only)
    function mint(address to, uint256 id, uint256 amount) external onlyShop {
        _mint(to, id, amount, "");
    }

    function mintBatch(address to, uint256[] calldata ids, uint256[] calldata amounts) external onlyShop {
        _mintBatch(to, ids, amounts, "");
    }

    // Burning (games only)
    function burn(address from, uint256 id, uint256 amount) external onlyGames {
        _burn(from, id, amount);
    }

    function burnBatch(address from, uint256[] calldata ids, uint256[] calldata amounts) external onlyGames {
        _burnBatch(from, ids, amounts);
    }

    // Transfer override (tradeability)
    function _beforeTokenTransfer(
        address operator,
        address from,
        address to,
        uint256[] memory ids,
        uint256[] memory amounts,
        bytes memory data
    ) internal override {
        if (from != address(0) && to != address(0)) {
            for (uint256 i = 0; i < ids.length; i++) {
                require(isTradeable[ids[i]], "card not tradeable");
            }
        }
        super._beforeTokenTransfer(operator, from, to, ids, amounts, data);
    }
}
