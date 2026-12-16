export const conditionKey = label => label.trim().normalize('NFC').toLocaleLowerCase('pt-BR');

export function changeCombatHp({ hp, hpMax, tempHp = 0 }, delta) {
  if (!Number.isSafeInteger(delta) || delta === 0 || (delta > 0 && !hpMax)) return null;
  if (delta > 0) {
    const amount = Math.min(delta, Math.max(0, hpMax - hp));
    return { hp: hp + amount, tempHp, amount };
  }
  const absorbed = Math.min(tempHp, -delta);
  const damage = Math.min(hp, -delta - absorbed);
  return { hp: hp - damage, tempHp: tempHp - absorbed, amount: absorbed + damage };
}

export function setCombatCondition(effects, { label, color, active }) {
  const normalized = conditionKey(label);
  if (!normalized) return null;
  const index = effects.findIndex(effect => conditionKey(effect.label) === normalized);
  if (!active) return effects.filter(effect => conditionKey(effect.label) !== normalized);
  if (index === -1) return effects.length < 32 ? [...effects, { label: label.trim(), color }] : null;
  return effects.map((effect, position) => position === index ? { ...effect, color } : effect);
}
