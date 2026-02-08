// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";

interface IGameState {
    function A() external view returns (int256);
    function B() external view returns (int256);
    function C() external view returns (int256);
    function epoch() external view returns (uint256);
}

contract PredictionMarket {
    IERC20 public token;
    IGameState public game;

    uint256 public constant B = 1000; // LMSR liquidity

    struct Market {
        uint256 epoch;
        uint8 metric;      // 0=A,1=B,2=C
        int256 threshold;  // basis points
        bool greaterThan;
        uint256 closeTime;
        uint256 yesShares;
        uint256 noShares;
        bool resolved;
        bool outcome;
    }

    Market[] public markets;

    mapping(uint256 => mapping(address => uint256)) public yesBalances;
    mapping(uint256 => mapping(address => uint256)) public noBalances;

    constructor(address _token, address _game) {
        token = IERC20(_token);
        game = IGameState(_game);
    }

    function createMarket(
        uint256 epoch,
        uint8 metric,
        int256 threshold,
        bool greaterThan,
        uint256 closeTime
    ) external {
        markets.push(Market({
            epoch: epoch,
            metric: metric,
            threshold: threshold,
            greaterThan: greaterThan,
            closeTime: closeTime,
            yesShares: 0,
            noShares: 0,
            resolved: false,
            outcome: false
        }));
    }

    function buyYes(uint256 id, uint256 amount) external {
        Market storage m = markets[id];
        require(block.timestamp < m.closeTime, "closed");
        token.transferFrom(msg.sender, address(this), amount);
        m.yesShares += amount;
        yesBalances[id][msg.sender] += amount;
    }

    function buyNo(uint256 id, uint256 amount) external {
        Market storage m = markets[id];
        require(block.timestamp < m.closeTime, "closed");
        token.transferFrom(msg.sender, address(this), amount);
        m.noShares += amount;
        noBalances[id][msg.sender] += amount;
    }

    function resolve(uint256 id) external {
        Market storage m = markets[id];
        require(!m.resolved, "resolved");
        require(game.epoch() > m.epoch, "epoch not over");

        int256 value =
            m.metric == 0 ? game.A() :
            m.metric == 1 ? game.B() :
                            game.C();

        m.outcome = m.greaterThan
            ? value >= m.threshold
            : value <= m.threshold;

        m.resolved = true;
    }

    function claim(uint256 id) external {
        Market storage m = markets[id];
        require(m.resolved, "not resolved");

        uint256 payout;
        if (m.outcome) {
            payout = yesBalances[id][msg.sender];
            yesBalances[id][msg.sender] = 0;
        } else {
            payout = noBalances[id][msg.sender];
            noBalances[id][msg.sender] = 0;
        }

        token.transfer(msg.sender, payout * 2);
    }
}