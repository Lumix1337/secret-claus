import { randomInt } from 'node:crypto';

function shuffle(values, choose) {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index--) {
    const swapIndex = choose(index + 1);
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}

export function drawNames(playerIds, exclusions, choose = randomInt) {
  if (playerIds.length < 2) return null;
  const excludedRecipients = new Map(playerIds.map((id) => [id, new Set([id])]));
  for (const [first, second] of exclusions) {
    excludedRecipients.get(first)?.add(second);
    excludedRecipients.get(second)?.add(first);
  }
  const recipientsByGiver = new Map(playerIds.map((giver) => {
    const excluded = excludedRecipients.get(giver);
    const eligible = playerIds.filter((recipient) => !excluded.has(recipient));
    return [giver, shuffle(eligible, choose)];
  }));
  const giverByRecipient = new Map();

  function assignRecipient(giver, visitedRecipients) {
    for (const recipient of recipientsByGiver.get(giver)) {
      if (visitedRecipients.has(recipient)) continue;
      visitedRecipients.add(recipient);
      const previousGiver = giverByRecipient.get(recipient);
      // A taken recipient can be reassigned if their current giver has another match.
      if (previousGiver !== undefined && !assignRecipient(previousGiver, visitedRecipients)) continue;
      giverByRecipient.set(recipient, giver);
      return true;
    }
    return false;
  }

  for (const giver of shuffle(playerIds, choose)) {
    if (!assignRecipient(giver, new Set())) return null;
  }
  return [...giverByRecipient].map(([recipient, giver]) => [giver, recipient]);
}
