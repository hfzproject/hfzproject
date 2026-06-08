/**
 * Snake game logic module.
 * Extracted from index.html for testability.
 */

const DEFAULT_GRID_SIZE = 14;
const DEFAULT_GAME_SPEED = 150;
const MIN_GAME_SPEED = 60;
const SPEED_DECREMENT = 5;
const SCORE_INCREMENT = 10;

function createSnakeGame(gridSize = DEFAULT_GRID_SIZE) {
  let snake = [{ x: 7, y: 7 }];
  let food = { x: 3, y: 3 };
  let dx = 1;
  let dy = 0;
  let score = 0;
  let gameSpeed = DEFAULT_GAME_SPEED;
  let gameRunning = false;

  function reset() {
    snake = [{ x: 7, y: 7 }];
    dx = 1;
    dy = 0;
    score = 0;
    gameSpeed = DEFAULT_GAME_SPEED;
    gameRunning = false;
    generateFood();
  }

  function generateFood() {
    food = {
      x: Math.floor(Math.random() * gridSize),
      y: Math.floor(Math.random() * gridSize),
    };

    for (const segment of snake) {
      if (segment.x === food.x && segment.y === food.y) {
        generateFood();
        break;
      }
    }
  }

  function changeDirection(direction) {
    if (!gameRunning) return false;

    switch (direction) {
      case 'up':
        if (dy === 0) { dx = 0; dy = -1; return true; }
        break;
      case 'down':
        if (dy === 0) { dx = 0; dy = 1; return true; }
        break;
      case 'left':
        if (dx === 0) { dx = -1; dy = 0; return true; }
        break;
      case 'right':
        if (dx === 0) { dx = 1; dy = 0; return true; }
        break;
    }
    return false;
  }

  function move() {
    if (!gameRunning) return { moved: false };

    const head = { x: snake[0].x + dx, y: snake[0].y + dy };

    // Wrap around edges
    if (head.x < 0) head.x = gridSize - 1;
    else if (head.x >= gridSize) head.x = 0;
    if (head.y < 0) head.y = gridSize - 1;
    else if (head.y >= gridSize) head.y = 0;

    // Check self-collision
    for (let i = 0; i < snake.length; i++) {
      if (head.x === snake[i].x && head.y === snake[i].y) {
        gameRunning = false;
        return { moved: true, gameOver: true };
      }
    }

    snake.unshift(head);

    // Check food collision
    let ate = false;
    if (head.x === food.x && head.y === food.y) {
      score += SCORE_INCREMENT;
      generateFood();
      ate = true;

      if (gameSpeed > MIN_GAME_SPEED) {
        gameSpeed -= SPEED_DECREMENT;
      }
    } else {
      snake.pop();
    }

    return { moved: true, gameOver: false, ate };
  }

  function start() {
    if (!gameRunning) {
      gameRunning = true;
      return true;
    }
    return false;
  }

  function stop() {
    if (gameRunning) {
      gameRunning = false;
      return true;
    }
    return false;
  }

  function getState() {
    return {
      snake: snake.map(s => ({ ...s })),
      food: { ...food },
      dx,
      dy,
      score,
      gameSpeed,
      gameRunning,
      gridSize,
    };
  }

  return {
    reset,
    generateFood,
    changeDirection,
    move,
    start,
    stop,
    getState,
  };
}

module.exports = {
  createSnakeGame,
  DEFAULT_GRID_SIZE,
  DEFAULT_GAME_SPEED,
  MIN_GAME_SPEED,
  SPEED_DECREMENT,
  SCORE_INCREMENT,
};
