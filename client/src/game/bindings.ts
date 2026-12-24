/** Remappable controls. settings.keys (Classic) and settings.easyKeys (Simple) hold only overrides: { [action]: code }. A code is KeyboardEvent.code, 'Mouse0'..'Mouse4', 'WheelUp' or 'WheelDown'; '' = unbound. */
export type Action =
  | 'forward' | 'back' | 'left' | 'right' | 'sprint' | 'jump' | 'shoot' | 'pass' | 'lob' | 'lob2' | 'tackle' | 'skill' | 'power' | 'switch' | 'shoot2' | 'pass2' | 'tackle2'
  | 'focus' | 'focus2' | 'camera' | 'scoreboard' | 'chat1' | 'chat2' | 'chat3' | 'chat4' | 'reset' | 'pause' | 'perf';

export const ACTIONS: readonly { id: Action; label: string; group: 'Move' | 'Ball' | 'Kung fu' | 'View' | 'Other'; fixed?: boolean }[] = [
  { id: 'forward', label: 'Run forward', group: 'Move' }, { id: 'back', label: 'Run back', group: 'Move' }, { id: 'left', label: 'Run left', group: 'Move' }, { id: 'right', label: 'Run right', group: 'Move' },
  { id: 'sprint', label: 'Sprint', group: 'Move' }, { id: 'jump', label: 'Jump / wind step', group: 'Move' },
  { id: 'shoot', label: 'Shoot (hold to charge)', group: 'Ball' }, { id: 'shoot2', label: 'Shoot (second key)', group: 'Ball' }, { id: 'pass', label: 'Pass / call for it', group: 'Ball' }, { id: 'pass2', label: 'Pass (second key)', group: 'Ball' }, { id: 'lob', label: 'Lob', group: 'Ball' }, { id: 'lob2', label: 'Lob (second key)', group: 'Ball' },
  { id: 'switch', label: 'Switch player (hold to choose)', group: 'Ball' },
  { id: 'tackle', label: 'Tackle / slide', group: 'Kung fu' }, { id: 'tackle2', label: 'Tackle (second key)', group: 'Kung fu' }, { id: 'skill', label: 'Dodge', group: 'Kung fu' }, { id: 'power', label: 'Chi power (hold)', group: 'Kung fu' },
  { id: 'focus', label: 'Ball focus (hold)', group: 'View' }, { id: 'focus2', label: 'Ball focus (second key)', group: 'View' }, { id: 'camera', label: 'Switch camera', group: 'View' }, { id: 'scoreboard', label: 'Scoreboard', group: 'View' },
  { id: 'chat1', label: 'Quick chat 1', group: 'Other' }, { id: 'chat2', label: 'Quick chat 2', group: 'Other' }, { id: 'chat3', label: 'Quick chat 3', group: 'Other' }, { id: 'chat4', label: 'Quick chat 4', group: 'Other' },
  { id: 'reset', label: 'Reset ball (training)', group: 'Other' }, { id: 'pause', label: 'Pause', group: 'Other', fixed: true }, { id: 'perf', label: 'Performance overlay', group: 'Other', fixed: true },
];

export const DEFAULT_KEYS: Readonly<Record<Action, string>> = {
  forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', sprint: 'ShiftLeft', jump: 'Space', shoot: 'Mouse0', pass: 'Mouse2', lob: 'Mouse1', lob2: 'KeyZ', switch: 'KeyQ', shoot2: 'KeyK', pass2: 'KeyJ', tackle2: 'KeyL',
  tackle: 'KeyE', skill: 'KeyC', power: 'KeyF', focus: 'AltLeft', focus2: 'KeyX', camera: 'KeyV', scoreboard: 'Tab', chat1: 'Digit1', chat2: 'Digit2', chat3: 'Digit3', chat4: 'Digit4',
  reset: 'KeyR', pause: 'Escape', perf: 'F3',
};

/** Simple: arrows and four keys (game/SimpleKeys.ts). Actions that are not listed do not exist there. */
export const EASY_KEYS: Readonly<Partial<Record<Action, string>>> = {
  forward: 'ArrowUp', back: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', shoot: 'KeyD', shoot2: 'Mouse0', pass: 'KeyS', pass2: 'Mouse2', tackle: 'KeyA', power: 'KeyW',
  camera: 'KeyV', scoreboard: 'Tab', chat1: 'Digit1', chat2: 'Digit2', chat3: 'Digit3', chat4: 'Digit4', reset: 'KeyR', pause: 'Escape', perf: 'F3',
};
const EASY_LABEL: Partial<Record<Action, string>> = { shoot: 'Shoot / tackle', shoot2: 'Shoot / tackle', pass: 'Pass, hold to lob / switch player', pass2: 'Pass / switch player', tackle: 'Dodge / slide', power: 'Power / jump' };
interface Keyed { controls?: string; keys?: Record<string, string>; easyKeys?: Record<string, string> }
export const isSimple = (s: { controls?: string } | undefined): boolean => s?.controls !== 'classic';
export const actionsFor = (simple: boolean) => simple ? ACTIONS.filter(a => a.id in EASY_KEYS).map(a => ({ ...a, label: EASY_LABEL[a.id] ?? a.label, group: a.group === 'Kung fu' ? 'Ball' as const : a.group })) : ACTIONS;
export const defaultKey = (s: Keyed | undefined, a: Action): string => isSimple(s) ? EASY_KEYS[a] ?? '' : DEFAULT_KEYS[a];
/** the key bound to an action in the controls that are in use; '' = none */
export const boundTo = (s: Keyed | undefined, a: Action): string => (isSimple(s) ? a in EASY_KEYS ? s?.easyKeys?.[a] : '' : s?.keys?.[a]) ?? defaultKey(s, a);

/** 'KeyW' -> 'W', 'Mouse0' -> 'LMB' ... for prompts and the settings screen. */
export function keyLabel(code: string): string {
  if (!code) return 'none';
  const named: Record<string, string> = { Mouse0: 'Left click', Mouse1: 'Middle click', Mouse2: 'Right click', Mouse3: 'Mouse 4', Mouse4: 'Mouse 5', WheelUp: 'Wheel up', WheelDown: 'Wheel down', ShiftLeft: 'Shift', ShiftRight: 'Right Shift',
    ControlLeft: 'Ctrl', ControlRight: 'Right Ctrl', AltLeft: 'Alt', AltRight: 'Right Alt', Escape: 'Esc', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Backquote: '`' };
  return named[code] ?? code.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Num ');
}
