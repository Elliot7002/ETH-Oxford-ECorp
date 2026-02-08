// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import "@openzeppelin/contracts/access/Ownable.sol";

interface ICards {
    function burn(address from, uint256 id, uint256 amount) external;
}

contract GameState is Ownable {
    // Cards + Oracle wiring
    ICards public cards;
    address public oracle;

    function setCards(address _cards) external onlyOwner {
        require(_cards != address(0), "cards zero");
        cards = ICards(_cards);
    }

    function setOracle(address _oracle) external onlyOwner {
        oracle = _oracle;
    }

    modifier onlyOracle() {
        require(msg.sender == oracle, "only oracle");
        _;
    }

    // Card IDs (must match Cards.sol)
    uint256 public constant ACC_A = 0;
    uint256 public constant ACC_B = 1;
    uint256 public constant ACC_C = 2;

    uint256 public constant SABOTAGE = 10;
    uint256 public constant REVERSAL = 11;
    uint256 public constant BEACON   = 12;
    uint256 public constant RELATIONAL = 13;

    uint256 public constant RARE_A = 20;
    uint256 public constant RARE_B = 21;
    uint256 public constant RARE_C = 22;

    // World state
    int256 public A;
    int256 public B;
    int256 public C;

    // Counters
    uint256 public totalAccumulatorPlays;
    uint256 public nextPlayId = 1;

    mapping(uint256 => bool) public playResolved;

    // Events
    event AccumulatorPlayRegistered(uint256 indexed playId, address indexed player, uint8 indexed resource, uint256 totalPlays);
    event SabotagePlayRegistered(uint256 indexed playId, address indexed player, uint8 indexed resource);
    event ReversalPlayRegistered(uint256 indexed playId, address indexed player, uint8 indexed resource);
    event BeaconPlayRegistered(uint256 indexed playId, address indexed player, uint8 indexed resource);
    event RelationalPlayRegistered(uint256 indexed playId, address indexed player, uint8 resource1, uint8 resource2);

    event DeltaApplied(uint256 indexed playId, uint8 indexed resource, int256 delta, int256 newValue, uint256 totalPlays);

    constructor(int256 initialA, int256 initialB, int256 initialC) {
        A = initialA;
        B = initialB;
        C = initialC;
    }

    // ================================
    // EPOCH
    // ================================

    uint256 public epoch = 1;
    uint256 public epochStartBlock;
    event EpochStarted(uint256 indexed epoch, uint256 startBlock);

    function startNewEpoch() external onlyOwner {
        epoch += 1;
        epochStartBlock = block.number;
        emit EpochStarted(epoch, epochStartBlock);
    }

    // ================================
    // SNAPSHOTS
    // ================================

    uint256 public nextSnapshotId = 1;
    event Snapshot(
        uint256 indexed snapshotId,
        int256 A,
        int256 B,
        int256 C,
        uint256 epoch,
        uint256 blockNumber,
        uint256 timestamp
    );

    function _emitSnapshot() internal {
        emit Snapshot(
            nextSnapshotId++,
            A,
            B,
            C,
            epoch,
            block.number,
            block.timestamp
        );
    }
    function emitSnapshot() external {
        _emitSnapshot();
    }



    function playAccumulator(uint8 resource) external {
        require(address(cards) != address(0), "cards not set");
        require(resource < 3, "bad resource");

        // burn the correct accumulator ID
        uint256 id = (resource == 0) ? ACC_A : (resource == 1) ? ACC_B : ACC_C;
        cards.burn(msg.sender, id, 1);

        uint256 playId = nextPlayId++;
        totalAccumulatorPlays += 1;

        emit AccumulatorPlayRegistered(playId, msg.sender, resource, totalAccumulatorPlays);
    }

    function playSabotage(uint8 resource) external {
        require(address(cards) != address(0), "cards not set");
        require(resource < 3, "bad resource");

        cards.burn(msg.sender, SABOTAGE, 1);

        uint256 playId = nextPlayId++;
        emit SabotagePlayRegistered(playId, msg.sender, resource);
    }

    function playReversal(uint8 resource) external {
        require(address(cards) != address(0), "cards not set");
        require(resource < 3, "bad resource");

        cards.burn(msg.sender, REVERSAL, 1);

        uint256 playId = nextPlayId++;
        emit ReversalPlayRegistered(playId, msg.sender, resource);
    }

    function playBeacon(uint8 resource) external {
        require(address(cards) != address(0), "cards not set");
        require(resource < 3, "bad resource");

        cards.burn(msg.sender, BEACON, 1);

        uint256 playId = nextPlayId++;
        emit BeaconPlayRegistered(playId, msg.sender, resource);
    }

    function playRelational(uint8 r1, uint8 r2) external {
        require(address(cards) != address(0), "cards not set");
        require(r1 < 3 && r2 < 3 && r1 != r2, "bad resources");

        cards.burn(msg.sender, RELATIONAL, 1);

        uint256 playId = nextPlayId++;
        emit RelationalPlayRegistered(playId, msg.sender, r1, r2);
    }

    // Oracle resolution (idempotent)
    function applyDeltaForPlay(uint256 playId, uint8 resource, int256 delta) external onlyOracle {
        require(!playResolved[playId], "play already resolved");
        require(resource < 3, "bad resource");

        playResolved[playId] = true;

        if (resource == 0) {
            A += delta;
            emit DeltaApplied(playId, resource, delta, A, totalAccumulatorPlays);
        } else if (resource == 1) {
            B += delta;
            emit DeltaApplied(playId, resource, delta, B, totalAccumulatorPlays);
        } else {
            C += delta;
            emit DeltaApplied(playId, resource, delta, C, totalAccumulatorPlays);
        }
    }
}
