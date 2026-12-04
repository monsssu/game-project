// Score leaderboard saved in the browser (localStorage).
const KEY = 'skull-escape-scores-v1';

export function getScores() {
  try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
}

// returns the rank index of the new entry (or -1 if it fell outside the top 10)
export function addScore(entry) {
  const list = getScores();
  list.push(entry);
  list.sort((a, b) => b.score - a.score);
  const top = list.slice(0, 10);
  localStorage.setItem(KEY, JSON.stringify(top));
  return top.indexOf(entry);
}
