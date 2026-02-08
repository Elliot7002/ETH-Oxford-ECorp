// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

// Update this import path depending on your OpenZeppelin version
// If using v5.x use "utils", if v4.x use "security"
import "@openzeppelin/contracts/security/ReentrancyGuard.sol";

contract PlasmaXPLMarket is ReentrancyGuard {
    address public immutable oracle;

    enum Operator { GTE, LTE, EQUAL }

    struct Market {
        string variable;
        bool isDelta;
        int256 targetValue;
        Operator op;
        int256 startValue;
        uint256 endTime;
        uint256 totalYes;
        uint256 totalNo;
        bool resolved;
        bool winnerIsYes; // This is the variable name we will use
    }

    mapping(uint256 => Market) public markets;
    mapping(uint256 => mapping(address => uint256)) public yesBets;
    mapping(uint256 => mapping(address => uint256)) public noBets;
    
    // Declared exactly once here
    uint256 public nextMarketId;

    event MarketCreated(uint256 indexed id, string varName, int256 target, uint256 endTime);
    event BetPlaced(uint256 indexed id, address indexed user, bool side, uint256 amount);
    event MarketResolved(uint256 indexed id, bool result, int256 finalValue);

    constructor(address _oracle) {
        oracle = _oracle;
    }

    function createMarket(
        string calldata _var,
        bool _isDelta,
        int256 _target,
        Operator _op,
        uint256 _duration,
        int256 _currentVal
    ) external returns (uint256) {
        require(msg.sender == oracle, "Only oracle creates markets");
        uint256 mid = nextMarketId++;
        markets[mid] = Market({
            variable: _var,
            isDelta: _isDelta,
            targetValue: _target,
            op: _op,
            startValue: _currentVal,
            endTime: block.timestamp + _duration,
            totalYes: 0,
            totalNo: 0,
            resolved: false,
            winnerIsYes: false
        });
        emit MarketCreated(mid, _var, _target, block.timestamp + _duration);
        return mid;
    }

    function placeBet(uint256 _mid, bool _side) external payable nonReentrant {
        Market storage m = markets[_mid];
        require(block.timestamp < m.endTime, "Market expired");
        require(!m.resolved, "Market already resolved");
        require(msg.value > 0, "Bet must be > 0");

        if (_side) {
            m.totalYes += msg.value;
            yesBets[_mid][msg.sender] += msg.value;
        } else {
            m.totalNo += msg.value;
            noBets[_mid][msg.sender] += msg.value;
        }

        emit BetPlaced(_mid, msg.sender, _side, msg.value);
    }

    function resolveMarket(uint256 _mid, int256 _finalValue) external {
        require(msg.sender == oracle, "Only oracle can resolve");
        Market storage m = markets[_mid];
        require(!m.resolved && block.timestamp >= m.endTime, "Cannot settle yet");

        int256 checkValue = m.isDelta ? (_finalValue - m.startValue) : _finalValue;

        // FIXED: Using 'm.winnerIsYes' instead of 'm.result'
        if (m.op == Operator.GTE) m.winnerIsYes = (checkValue >= m.targetValue);
        else if (m.op == Operator.LTE) m.winnerIsYes = (checkValue <= m.targetValue);
        else m.winnerIsYes = (checkValue == m.targetValue);

        m.resolved = true;
        emit MarketResolved(_mid, m.winnerIsYes, _finalValue);
    }

    function claimWinnings(uint256 _mid) external nonReentrant {
        Market storage m = markets[_mid];
        require(m.resolved, "Not resolved");

        uint256 userBet;
        uint256 totalWinningPool;
        uint256 totalLosingPool;

        if (m.winnerIsYes) {
            userBet = yesBets[_mid][msg.sender];
            yesBets[_mid][msg.sender] = 0;
            totalWinningPool = m.totalYes;
            totalLosingPool = m.totalNo;
        } else {
            userBet = noBets[_mid][msg.sender];
            noBets[_mid][msg.sender] = 0;
            totalWinningPool = m.totalNo;
            totalLosingPool = m.totalYes;
        }

        require(userBet > 0, "No winning shares");

        // Calculate payout: Your Bet + (Your Share % * Losing Pool)
        uint256 payout = userBet + (userBet * totalLosingPool / totalWinningPool);
        
        (bool success, ) = msg.sender.call{value: payout}("");
        require(success, "Transfer failed");
    }
}