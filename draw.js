import { randomInt } from 'node:crypto';

function shuffle(values, choose) {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index--) {
    const swap = choose(index + 1);
    [result[index], result[swap]] = [result[swap], result[index]];
  }
  return result;
}

export function drawNames(ids, exclusions, choose = randomInt) {
  const barred = new Map(ids.map((id) => [id, new Set([id])]));
  for (const [first, second] of exclusions) {
    barred.get(first).add(second);
    barred.get(second).add(first);
  }
  const options = new Map(ids.map((id) => [
    id,
    shuffle(ids.filter((candidate) => !barred.get(id).has(candidate)), choose),
  ]));
  const assignments = new Map();

  function findRecipient(giver, visited) {
    for (const recipient of options.get(giver)) {
      if (visited.has(recipient)) continue;
      visited.add(recipient);
      const otherGiver = assignments.get(recipient);
      if (otherGiver === undefined || findRecipient(otherGiver, visited)) {
        assignments.set(recipient, giver);
        return true;
      }
    }
    return false;
  }

  for (const giver of shuffle(ids, choose)) {
    if (!findRecipient(giver, new Set())) return null;
  }
  return [...assignments].map(([recipient, giver]) => [giver, recipient]);
}
