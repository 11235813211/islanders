import {
  ArrowLeftRight,
  BarChart3,
  Compass,
  Dices,
  Flame,
  FlaskConical,
  Gift,
  Hash,
  Hourglass,
  Landmark,
  Minus,
  Mountain,
  Palette,
  Plus,
  Route,
  Sailboat,
  Shield,
  Snowflake,
  Timer,
  TrainFront,
  Trophy,
} from 'lucide-react';
import type { ComponentType, ReactNode } from 'react';
import { CARTOGRAPHERS_VARIANTS } from '../../../shared/cartographers';
import {
  AUTO_ROLL_SECONDS,
  DECISION_SECONDS,
  DISCARD_RISES_FROM,
  DISCOVERY_RULES,
  TRADE_SECONDS,
  VICTORY_POINT_RANGE,
} from '../../../shared/settings';
import { type DiscoveryRule, type GameSettings, type GameView, PIECE_STYLES } from '../../../shared/types';
import ArtStylesButton, { ART_STYLE_NAMES } from './ArtStyles';
import RoomRewards from './RoomRewards';

/** Choices for a setting that follows the table size (shared/settings.ts onAt). */
const PLAYER_COUNT_OPTIONS = [
  { value: 'auto', label: 'Except 2 players' },
  { value: 'always', label: 'Always' },
  { value: 'never', label: 'Never' },
];

/**
 * Lobby settings are data. To add a setting: add the field to GameSettings,
 * validate it in shared/settings.ts, then add one entry to a category below.
 * The map itself is chosen above the settings (MapChoice.tsx).
 */
export type Control =
  | { kind: 'select'; options: { value: string | number; label: string }[] }
  | { kind: 'toggle' }
  | { kind: 'stepper'; min: number; max: number }
  | { kind: 'seconds'; min: number; max: number };
export interface SettingDef {
  key: keyof GameSettings;
  label: string;
  /** One line under the label; it may follow the chosen value. */
  hint: string | ((settings: GameSettings) => string);
  icon: ReactNode;
  control: Control;
  /** Show the setting only when this holds (default: always). */
  when?: (view: GameView) => boolean;
  /** Settings of one expansion share a colored box inside their category (see THEMES). */
  theme?: Theme;
  /** Only admins see it (the server checks too: server/admin-actions.ts). */
  admin?: boolean;
  /** Less used: shown in its category only after "All settings" (see RoomLobby). */
  advanced?: boolean;
  /** A question to confirm before this change, or null to apply it straight away. */
  confirm?: (view: GameView, value: GameSettings[keyof GameSettings]) => string | null;
  /** A control beside the setting that everyone can use, host or not. */
  preview?: ComponentType<SettingPreviewProps>;
  /** A select that sets more than its `key`: the option the settings show, and what each option sets. */
  combined?: {
    read: (settings: GameSettings) => string;
    write: (value: string) => Partial<GameSettings>;
  };
}
export interface SettingPreviewProps {
  view: GameView;
}
export type Theme = 'knights' | 'seafarers' | 'tropics' | 'cartographers';
/** Titles of the themed boxes, in the order they appear. */
export const THEMES: Record<Theme, string> = {
  knights: 'Cities & Knights',
  seafarers: 'Seafarers',
  tropics: 'Volcanoes and jungles',
  cartographers: 'Cartographers',
};
/** The room's look as one choice: Normal, Christmas, or Christmas Candy (which includes Christmas). */
function lookOf(settings: GameSettings): string {
  if (settings.christmasCandy) return 'candy';
  return settings.christmas ? 'christmas' : 'normal';
}

/** The look settings for one choice; linkChristmas then brings the pieces and the North Pole. */
function lookSettings(look: string): Partial<GameSettings> {
  return { christmas: look !== 'normal', christmasCandy: look === 'candy' };
}

export interface Category {
  id: string;
  title: string;
  tone: 'sea' | 'sand' | 'brick' | 'forest' | 'ore';
  settings: SettingDef[];
  /** A control bigger than one row, shown after the rows (it hides itself when it does not apply). */
  extra?: ComponentType<ExtraProps>;
  /** The extra control is shown only with "All settings". */
  extraAdvanced?: boolean;
}
export interface ExtraProps {
  view: GameView;
  host: boolean;
  busy: boolean;
  change: (next: Partial<GameSettings>) => void;
}

export const CATEGORIES: Category[] = [
  {
    id: 'expansions',
    title: 'Expansions',
    tone: 'sea',
    settings: [
      {
        key: 'citiesKnights',
        theme: 'knights',
        label: 'Cities & Knights',
        hint: 'Commodities, city improvements, knights, barbarians, and progress cards. Plays to 13 points.',
        icon: <Shield size={20} />,
        control: { kind: 'toggle' },
      },
      {
        key: 'seafarers',
        theme: 'seafarers',
        label: 'Ships and pirate',
        hint: 'Off: no ships or pirate, so other islands can’t be reached.',
        icon: <Sailboat size={20} />,
        // Only maps made for Seafarers offer it (or a room that has it on, so it can be turned off).
        when: view => view.features.sea || view.settings.seafarers,
        control: { kind: 'toggle' },
        confirm: (view, on) =>
          !on && view.features.sea
            ? 'This map is made for Seafarers. Without it there are no ships or pirate, so other islands can’t be reached. Turn Seafarers off anyway?'
            : null,
      },
      {
        key: 'routeLinks',
        advanced: true,
        theme: 'seafarers',
        label: 'Roads meet ships',
        hint: 'Anywhere along your route, or only at your settlement or city (the published rule).',
        icon: <Route size={20} />,
        when: view => view.seafaring,
        control: {
          kind: 'select',
          options: [
            { value: 'anywhere', label: 'Anywhere' },
            { value: 'settlement', label: 'At a settlement' },
          ],
        },
      },
      {
        key: 'volcanoStart',
        advanced: true,
        theme: 'tropics',
        label: 'Start next to volcanoes',
        hint: 'Whether setup settlements may touch a volcano.',
        icon: <Mountain size={20} />,
        when: view => view.features.volcano,
        control: { kind: 'toggle' },
      },
      {
        key: 'volcanoDice',
        advanced: true,
        theme: 'tropics',
        label: 'Eruption dice',
        hint: 'Random, or balanced: each volcano draws from its own deck of 12 with every corner twice.',
        icon: <Dices size={20} />,
        when: view => view.features.volcano,
        control: {
          kind: 'select',
          options: [
            { value: 'random', label: 'Random' },
            { value: 'balanced', label: 'Balanced' },
          ],
        },
      },
      {
        key: 'volcanoGold',
        advanced: true,
        theme: 'tropics',
        label: 'Volcanoes pay',
        hint: 'On: a volcano pays a resource of your choice, then erupts. Off: it only erupts.',
        icon: <Flame size={20} />,
        when: view => view.features.volcano,
        control: { kind: 'toggle' },
      },
      {
        key: 'discoveries',
        advanced: true,
        theme: 'tropics',
        label: 'Jungle discoveries',
        hint: 'Kept safe is the published rule. Tradable: also traded and discarded on a 7. Like a card: also stolen and taken by Monopoly.',
        icon: <Compass size={20} />,
        when: view => view.jungle,
        control: {
          kind: 'select',
          options: (Object.keys(DISCOVERY_RULES) as DiscoveryRule[]).map(value => ({
            value,
            label: DISCOVERY_RULES[value].label,
          })),
        },
      },
      {
        key: 'cartographersVariant',
        admin: true,
        theme: 'cartographers',
        label: 'Rules variant',
        hint: settings => CARTOGRAPHERS_VARIANTS[settings.cartographersVariant].description,
        icon: <FlaskConical size={20} />,
        when: view => view.cartographers,
        control: {
          kind: 'select',
          options: Object.entries(CARTOGRAPHERS_VARIANTS).map(([id, { label }]) => ({ value: Number(id), label })),
        },
      },
      {
        key: 'chartSpecial',
        advanced: true,
        theme: 'cartographers',
        label: 'Chart gold and volcanoes',
        hint: 'Whether gold fields and volcanoes can be charted.',
        icon: <Compass size={20} />,
        when: view => view.cartographers,
        control: { kind: 'toggle' },
      },
    ],
  },
  {
    id: 'art',
    title: 'Art',
    tone: 'sand',
    settings: [
      {
        key: 'numberLayout',
        label: 'Number layout',
        hint: 'Standard follows the printed spiral; random keeps 6s and 8s apart.',
        icon: <Hash size={20} />,
        // Designed maps always draw balanced numbers.
        when: view => !view.map,
        control: {
          kind: 'select',
          options: [
            { value: 'ordered', label: 'Standard' },
            { value: 'random', label: 'Random' },
          ],
        },
      },
      {
        key: 'christmas',
        label: 'Art style',
        hint: 'Christmas: snowy tiles, Christmas pieces, and the North Pole. Candy adds candy tiles.',
        icon: <Gift size={20} />,
        combined: { read: lookOf, write: lookSettings },
        control: {
          kind: 'select',
          options: [
            { value: 'normal', label: 'Normal' },
            { value: 'christmas', label: 'Christmas' },
            { value: 'candy', label: 'Christmas Candy' },
          ],
        },
      },
      {
        key: 'candyTrains',
        label: 'Candy train',
        hint: 'A train that brings cards to buildings on its track. Maps without a track get one.',
        icon: <TrainFront size={20} />,
        when: view => view.settings.christmasCandy,
        control: { kind: 'toggle' },
      },
      {
        key: 'pieceStyle',
        label: 'Piece style',
        hint: 'How the pieces look. The rules are the same.',
        icon: <Palette size={20} />,
        preview: ArtStylesButton,
        control: {
          kind: 'select',
          options: PIECE_STYLES.map(style => ({ value: style, label: ART_STYLE_NAMES[style] })),
        },
      },
    ],
  },
  {
    id: 'rules',
    title: 'Rules',
    tone: 'brick',
    extra: RoomRewards,
    extraAdvanced: true,
    settings: [
      {
        key: 'victoryPoints',
        label: 'Points to win',
        hint: 'The first player to reach this on their turn wins.',
        icon: <Trophy size={20} />,
        control: { kind: 'stepper', min: VICTORY_POINT_RANGE.min, max: VICTORY_POINT_RANGE.max },
      },
      {
        key: 'discardLimit',
        label: 'Discard limit',
        hint: 'On a 7, anyone holding more than this discards half.',
        icon: <Shield size={20} />,
        control: { kind: 'select', options: [7, 8, 9, 10, 12].map(n => ({ value: n, label: `${n} cards` })) },
      },
      {
        key: 'discardRises',
        advanced: true,
        label: 'Discard limit rises',
        hint: `In games to ${DISCARD_RISES_FROM} or more points, the limit goes up to the leader’s visible points once they pass it.`,
        icon: <Shield size={20} />,
        control: { kind: 'toggle' },
      },
      {
        key: 'friendlyRobber',
        advanced: true,
        label: 'Friendly robber',
        hint: 'The robber skips players with 2 or fewer visible points.',
        icon: <Shield size={20} />,
        control: { kind: 'toggle' },
      },
      {
        key: 'northPole',
        advanced: true,
        label: 'North Pole',
        hint: 'Santa lives on a desert with its own number, and nobody settles beside it. Roll the number and pick another player’s building: Santa brings them a random resource.',
        icon: <Snowflake size={20} />,
        control: { kind: 'select', options: PLAYER_COUNT_OPTIONS },
      },
    ],
  },
  {
    id: 'timing',
    title: 'Timing',
    tone: 'forest',
    settings: [
      {
        key: 'autoRollSeconds',
        advanced: true,
        label: 'Automatic dice roll',
        hint: 'Rolls for the player if they wait this long.',
        icon: <Dices size={20} />,
        control: {
          kind: 'select',
          options: AUTO_ROLL_SECONDS.map(n => ({ value: n, label: n ? `${n} seconds` : 'Off' })),
        },
      },
      {
        key: 'turnSeconds',
        label: 'Turn time limit',
        hint: 'Seconds per turn. A bot finishes the turn when time runs out.',
        icon: <Timer size={20} />,
        control: { kind: 'seconds', min: 15, max: 900 },
      },
      {
        key: 'tradeSeconds',
        advanced: true,
        label: 'Trade offers last',
        hint: 'How long other players have to answer a trade offer.',
        icon: <ArrowLeftRight size={20} />,
        control: { kind: 'select', options: TRADE_SECONDS.map(n => ({ value: n, label: `${n} seconds` })) },
      },
      {
        key: 'decisionSeconds',
        advanced: true,
        label: 'Short choices',
        hint: 'Seconds to move the robber, steal, discard, or pick gold before a bot picks for you.',
        icon: <Hourglass size={20} />,
        control: { kind: 'select', options: DECISION_SECONDS.map(n => ({ value: n, label: `${n} seconds` })) },
      },
    ],
  },
  {
    id: 'table',
    title: 'Table',
    tone: 'ore',
    settings: [
      {
        key: 'diceMode',
        advanced: true,
        label: 'Dice',
        hint: 'Balanced: rolls come from a shuffled deck of all 36 combinations, with fewer repeats in a row.',
        icon: <Dices size={20} />,
        control: {
          kind: 'select',
          options: [
            { value: 'balanced', label: 'Balanced' },
            { value: 'random', label: 'Random' },
          ],
        },
      },
      {
        key: 'trackDice',
        advanced: true,
        label: 'Dice results tracker',
        hint: 'Shows how often each number has been rolled.',
        icon: <BarChart3 size={20} />,
        control: { kind: 'toggle' },
      },
      {
        key: 'showBank',
        advanced: true,
        label: 'Show bank cards',
        hint: 'Everyone sees how many cards of each resource the bank has left. With two players the counts give away the other player’s hand.',
        icon: <Landmark size={20} />,
        control: {
          kind: 'select',
          options: PLAYER_COUNT_OPTIONS,
        },
      },
    ],
  },
];

/**
 * One setting's control. `readOnly` (everyone but the host) still lets a select open and a number
 * be read, so others can see the choices; nothing they pick is sent.
 */
export function SettingControl({
  def,
  settings,
  disabled,
  readOnly,
  change,
}: {
  def: SettingDef;
  settings: GameSettings;
  disabled: boolean;
  readOnly: boolean;
  change: (next: Partial<GameSettings>) => void;
}) {
  const value = def.combined ? def.combined.read(settings) : settings[def.key];
  const { control } = def;
  const locked = disabled || readOnly;
  if (control.kind === 'toggle')
    return (
      <input
        className="switch-input"
        type="checkbox"
        aria-label={def.label}
        checked={value as boolean}
        disabled={locked}
        onChange={e => change({ [def.key]: e.target.checked })}
      />
    );
  if (control.kind === 'select')
    return (
      <select
        aria-label={def.label}
        value={String(value)}
        disabled={disabled && !readOnly}
        aria-readonly={readOnly || undefined}
        onChange={e => {
          // Only the host's choice counts: put the room's value back.
          if (readOnly) {
            e.target.value = String(value);
            return;
          }
          const option = control.options.find(o => String(o.value) === e.target.value)!;
          change(def.combined ? def.combined.write(String(option.value)) : { [def.key]: option.value });
        }}
      >
        {control.options.map(o => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    );
  if (control.kind === 'stepper') {
    const n = value as number;
    return (
      <span className="setting-stepper" role="group" aria-label={def.label}>
        <button
          type="button"
          aria-label={`Fewer ${def.label.toLowerCase()}`}
          disabled={locked || n <= control.min}
          onClick={() => change({ [def.key]: n - 1 })}
        >
          <Minus size={16} />
        </button>
        <output aria-live="polite">{n}</output>
        <button
          type="button"
          aria-label={`More ${def.label.toLowerCase()}`}
          disabled={locked || n >= control.max}
          onClick={() => change({ [def.key]: n + 1 })}
        >
          <Plus size={16} />
        </button>
      </span>
    );
  }
  return (
    <input
      className="setting-number"
      aria-label={def.label}
      type="number"
      min={control.min}
      max={control.max}
      defaultValue={value as number}
      key={value as number}
      disabled={disabled && !readOnly}
      readOnly={readOnly}
      onBlur={e => {
        if (readOnly) return;
        const n = Number(e.target.value);
        if (n !== value && Number.isInteger(n) && n >= control.min && n <= control.max) change({ [def.key]: n });
      }}
    />
  );
}
