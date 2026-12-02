import type { Account } from '../native';

/**
 * 按 AI 返回的账户名称或尾号匹配本地启用账户：
 * 精确名称 → 卡号后四位 → 唯一包含匹配；多候选时返回 undefined 避免误判。
 */
export function matchAccountIdByName(
  accountName: string | undefined,
  accounts: Account[],
): string | undefined {
  const needle = accountName?.trim().toLowerCase();
  if (!needle || accounts.length === 0) return undefined;

  const exact = accounts.find((a) => a.name.trim().toLowerCase() === needle);
  if (exact) return exact.id;

  const tailMatches = accounts.filter(
    (a) => Boolean(a.cardTail?.trim()) && needle.includes(a.cardTail!.trim().toLowerCase()),
  );
  if (tailMatches.length === 1) return tailMatches[0].id;

  const fuzzy = accounts.filter((a) => {
    const name = a.name.trim().toLowerCase();
    return name.includes(needle) || needle.includes(name);
  });
  if (fuzzy.length === 1) return fuzzy[0].id;

  return undefined;
}
