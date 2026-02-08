// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import "@openzeppelin/contracts/security/ReentrancyGuard.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

// Add to the top of the contract near the ICards1155 interface (replace previous minimal interface)
interface ICards1155 {
    function mintBatch(address to, uint256[] calldata ids, uint256[] calldata amounts) external;

    // ERC1155 helpers we need
    function balanceOf(address owner, uint256 id) external view returns (uint256);
    function isApprovedForAll(address account, address operator) external view returns (bool);
    function safeTransferFrom(address from, address to, uint256 id, uint256 amount, bytes calldata data) external;
}


contract Shop is ReentrancyGuard, Ownable {
    using SafeERC20 for IERC20;

    IERC20 public immutable paymentToken;
    ICards1155 public immutable cards;

    address public oracle;

    // Config
    uint256 public constant P0 = 5e17; // 0.5 token (18 decimals)
    uint256 public constant Q0 = 5;    // 5% base rare chance
    uint256 public constant QMAX = 35; // cap

    // Epoch (no mass reset required)
    uint256 public epoch = 1;

    struct UserEpoch {
        uint256 epoch;
        uint256 purchases;
    }
    mapping(address => UserEpoch) private _userEpoch;

    // Pack tracking
    uint256 public nextPackId = 1;

    mapping(uint256 => address) public packOwner;
    mapping(uint256 => uint256) public packPaid;
    mapping(uint256 => uint256) public packQ; // percent 0..100
    mapping(uint256 => bool)    public packFinalized;

    // Events (debug-rich)
    event EpochStarted(uint256 indexed epoch);

    event PackPurchased(
        address indexed user,
        uint256 indexed packId,
        uint256 paid,
        uint256 price,
        uint256 extraPay,
        uint256 qPercent,
        uint256 epoch,
        uint256 purchasesThisEpoch,
        uint256 B,
        uint256 Bavg
    );

    event PackFinalized(
        address indexed user,
        uint256 indexed packId,
        uint256[] ids,
        uint256[] amounts
    );

    modifier onlyOracle() {
        require(msg.sender == oracle, "only oracle");
        _;
    }

    constructor(address _paymentToken, address _cards, address _oracle) {
        require(_paymentToken != address(0), "payment token zero");
        require(_cards != address(0), "cards zero");
        paymentToken = IERC20(_paymentToken);
        cards = ICards1155(_cards);
        oracle = _oracle;
    }

    function setOracle(address _oracle) external onlyOwner {
        oracle = _oracle;
    }

    function startNewEpoch() external onlyOwner {
        epoch += 1;
        emit EpochStarted(epoch);
    }

    function purchasesThisEpoch(address user) public view returns (uint256) {
        UserEpoch memory ue = _userEpoch[user];
        if (ue.epoch != epoch) return 0;
        return ue.purchases;
    }

    // Simple, correct price curve (debuggable)
    // - discount depends on B
    // - inflation: +5% per 10 purchases in current epoch
    function priceOf(address user, uint256 B) public view returns (uint256) {
        uint256 k = purchasesThisEpoch(user);

        uint256 discountPct = (25 * B) / (3 + B); // 0..25
        uint256 base = (P0 * (100 - discountPct)) / 100;

        uint256 tens = k / 10; // integer buckets
        uint256 num = powInt(105, tens);
        uint256 den = powInt(100, tens);

        return (base * num) / den;
    }

    // Deterministic Qn (oracle uses it as probability; oracle provides randomness)
    function computeQn(address user, uint256 B, uint256 Bavg, uint256 paid) public view returns (uint256) {
        uint256 price = priceOf(user, B);
        if (price == 0) return Q0;

        // builder bonus: up to +15% (scaled by ratio)
        uint256 builderBonus = 0;
        if (B + Bavg > 0) {
            // ratio in [0..100]
            uint256 ratio = (B * 100) / (B + Bavg);
            // +0..15
            builderBonus = (15 * ratio) / 100;
        }

        // spend bonus: if paid > price, add up to +15%
        uint256 spendBonus = 0;
        if (paid > price) {
            uint256 extra = paid - price;
            // extra/price in [0..∞) scaled by 100
            uint256 pct = (extra * 100) / price;
            // map 0..100% extra => 0..15 bonus
            if (pct > 100) pct = 100;
            spendBonus = (15 * pct) / 100;
        }

        uint256 q = Q0 + builderBonus + spendBonus;
        if (q > QMAX) q = QMAX;
        return q;
    }

    function buyPack(uint256 B, uint256 Bavg, uint256 extraPay) external nonReentrant {
        uint256 price = priceOf(msg.sender, B);
        uint256 total = price + extraPay;

        // pull funds
        paymentToken.safeTransferFrom(msg.sender, address(this), total);

        // update user epoch purchases
        UserEpoch storage ue = _userEpoch[msg.sender];
        if (ue.epoch != epoch) {
            ue.epoch = epoch;
            ue.purchases = 0;
        }
        ue.purchases += 1;

        uint256 q = computeQn(msg.sender, B, Bavg, total);

        uint256 packId = nextPackId++;
        packOwner[packId] = msg.sender;
        packPaid[packId] = total;
        packQ[packId] = q;

        emit PackPurchased(msg.sender, packId, total, price, extraPay, q, epoch, ue.purchases, B, Bavg);
    }

    // === MARKETPLACE STORAGE & EVENTS ===
    // place somewhere in Shop contract state section

    struct Listing {
        address seller;
        uint256 tokenId;
        uint256 amount;
        uint256 price; // total price for the amount (in paymentToken smallest units)
        bool active;
    }

    uint256 public nextListingId = 1;
    mapping(uint256 => Listing) public listings;

    // Events
    event Listed(uint256 indexed listingId, address indexed seller, uint256 tokenId, uint256 amount, uint256 price);
    event ListingCancelled(uint256 indexed listingId);
    event ItemSold(uint256 indexed listingId, address indexed buyer, uint256 amount, uint256 pricePaid);

    // === LIST / CANCEL / BUY FUNCTIONS ===
    // Seller lists an amount of an ERC1155 token for sale.
    // Seller must have enough balance and must have approved the Shop contract via setApprovalForAll(cardsContract, shop)
    function listForSale(uint256 tokenId, uint256 amount, uint256 price) external nonReentrant {
        require(amount > 0, "amount 0");
        require(price > 0, "price 0");

        // seller balance and approval
        uint256 bal = cards.balanceOf(msg.sender, tokenId);
        require(bal >= amount, "insufficient token balance");
        require(cards.isApprovedForAll(msg.sender, address(this)), "approve shop first");

        uint256 listingId = nextListingId++;
        listings[listingId] = Listing({
            seller: msg.sender,
            tokenId: tokenId,
            amount: amount,
            price: price,
            active: true
        });

        emit Listed(listingId, msg.sender, tokenId, amount, price);
    }

    // Seller can cancel an active listing (partially cancel not supported in this minimal version)
    function cancelListing(uint256 listingId) external nonReentrant {
        Listing storage L = listings[listingId];
        require(L.active, "not active");
        require(L.seller == msg.sender, "not seller");
        L.active = false;
        emit ListingCancelled(listingId);
    }

    // Buyer purchases up to `amount` of the listing. Price is pro-rated.
    // Buyer must approve Shop to spend paymentToken.
    function buyFromListing(uint256 listingId, uint256 amount) external nonReentrant {
        Listing storage L = listings[listingId];
        require(L.active, "not active");
        require(amount > 0 && amount <= L.amount, "invalid amount");

        uint256 unitPrice = L.price / L.amount; // integer division; leftover satoshi retained by seller
        uint256 totalPrice = unitPrice * amount;

        // Transfer paymentToken from buyer to seller
        paymentToken.safeTransferFrom(msg.sender, L.seller, totalPrice);

        // Transfer card(s) from seller to buyer
        cards.safeTransferFrom(L.seller, msg.sender, L.tokenId, amount, "");

        // Update listing amount or close it
        L.amount -= amount;
        if (L.amount == 0) {
            L.active = false;
        }

        emit ItemSold(listingId, msg.sender, amount, totalPrice);
    }


    // Oracle mints explicit ERC1155 IDs and amounts
    function finalizePack(uint256 packId, uint256[] calldata ids, uint256[] calldata amounts) external onlyOracle {
        require(!packFinalized[packId], "pack already finalized");
        address user = packOwner[packId];
        require(user != address(0), "unknown pack");
        require(ids.length == amounts.length, "length mismatch");
        require(ids.length > 0, "empty mint");

        packFinalized[packId] = true;

        cards.mintBatch(user, ids, amounts);

        emit PackFinalized(user, packId, ids, amounts);
    }

    function powInt(uint256 a, uint256 e) internal pure returns (uint256) {
        if (e == 0) return 1;
        uint256 r = 1;
        uint256 b = a;
        uint256 exp = e;
        while (exp > 0) {
            if (exp & 1 == 1) r = r * b;
            b = b * b;
            exp >>= 1;
        }
        return r;
    }
}
