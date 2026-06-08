/**
 * Tic-Tac-Toe game logic module.
 * Extracted from index.html for testability.
 */

const WIN_CONDITIONS = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8], // rows
  [0, 3, 6], [1, 4, 7], [2, 5, 8], // columns
  [0, 4, 8], [2, 4, 6],             // diagonals
];

function createTicTacToeGame() {
  let board = ['', '', '', '', '', '', '', '', ''];
  let playerScore = 0;
  let botScore = 0;
  let gameActive = true;

  function reset() {
    board = ['', '', '', '', '', '', '', '', ''];
    gameActive = true;
  }

  function checkWin(player) {
    return WIN_CONDITIONS.some(condition =>
      condition.every(index => board[index] === player)
    );
  }

  function getEmptyCells() {
    return board
      .map((cell, index) => (cell === '' ? index : null))
      .filter(index => index !== null);
  }

  function botMove() {
    const emptyCells = getEmptyCells();
    if (emptyCells.length === 0 || !gameActive) return null;

    const randomIndex = emptyCells[Math.floor(Math.random() * emptyCells.length)];
    board[randomIndex] = 'O';

    if (checkWin('O')) {
      botScore++;
      gameActive = false;
      return { index: randomIndex, result: 'bot_wins' };
    }

    if (board.every(cell => cell !== '')) {
      gameActive = false;
      return { index: randomIndex, result: 'draw' };
    }

    return { index: randomIndex, result: 'continue' };
  }

  function playerMove(index) {
    if (index < 0 || index > 8) return null;
    if (board[index] !== '' || !gameActive) return null;

    board[index] = 'X';

    if (checkWin('X')) {
      playerScore++;
      gameActive = false;
      return { result: 'player_wins' };
    }

    if (board.every(cell => cell !== '')) {
      gameActive = false;
      return { result: 'draw' };
    }

    return { result: 'continue' };
  }

  function getState() {
    return {
      board: [...board],
      playerScore,
      botScore,
      gameActive,
    };
  }

  return {
    reset,
    checkWin,
    getEmptyCells,
    botMove,
    playerMove,
    getState,
  };
}

module.exports = {
  createTicTacToeGame,
  WIN_CONDITIONS,
};
