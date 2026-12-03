import { scoutRules } from '../../../shared/cartographers';
import { BUILD_COSTS } from '../../../shared/engine';
import { shownDiscardLimit } from '../../../shared/settings';
import type { GameView } from '../../../shared/types';
import type { HelpSection } from './helpContent';

/**
 * The rules tabs of the help dialog: the base game and each expansion, written for people who
 * know roughly how the board game goes. How to do things on this site is the How to tab
 * (helpContent.ts). Keep these in step with docs/rules.md.
 */

function base(view: GameView): HelpSection[] {
  return [
    {
      tab: 'base',
      title: 'Setup',
      lines: [
        'Turn order is drawn at random. Each player places a settlement and a road, then again in reverse order.',
        'Your second settlement pays one card from each tile beside it. Gold, a volcano that pays, or a split tile lets you pick that card before placing the road.',
      ],
    },
    {
      tab: 'base',
      title: 'A turn',
      lines: [
        'Roll the dice. Every tile with that number pays 1 card per settlement and 2 per city beside it.',
        'Then trade and build in any order, and end your turn.',
      ],
    },
    {
      tab: 'base',
      title: 'Costs',
      lines: [
        'Road: lumber and brick. Settlement: lumber, brick, wool, and grain. City: 2 grain and 3 ore. Development card: wool, grain, and ore.',
        'A settlement needs your road and no building on the corners next to it.',
      ],
    },
    {
      tab: 'base',
      title: 'A 7',
      lines: [
        `Anyone holding more than ${shownDiscardLimit(view)} cards discards half. The roller moves the robber and takes a card from someone beside it.`,
        'The robber stops its tile from paying.',
        ...(view.settings.friendlyRobber
          ? ['In this room the robber skips players with 2 or fewer visible points.']
          : []),
      ],
    },
    {
      tab: 'base',
      title: 'Trading',
      lines: [
        'Trade with the bank at 4:1, or 3:1 and 2:1 at your harbors.',
        'Players trade with whoever’s turn it is. Here anyone may also offer off turn: a deal between two other players happens at the start of the next turn of either one.',
      ],
    },
    {
      tab: 'base',
      title: 'Points',
      lines: [
        'Settlement 1, city 2. Longest Road (5 or more) and Largest Army (3 or more knights) are 2 each. Victory Point cards are 1 each.',
        `First to ${view.settings.victoryPoints} points on their turn wins.`,
      ],
    },
  ];
}

function seafarers(): HelpSection[] {
  return [
    {
      tab: 'seafarers',
      title: 'Ships',
      lines: [
        'A ship costs lumber and wool and goes on an edge beside water. A line of ships counts like a road for Longest Road.',
        'Once per turn you may move the open end ship of a line, but not one built this turn.',
        'Your first settlement on each new island earns bonus points on some maps.',
      ],
    },
    {
      tab: 'seafarers',
      title: 'The pirate',
      lines: [
        'On a 7 or a knight you may move the pirate instead of the robber. It steals from ship owners beside it.',
        'Ships can’t be built or moved beside the pirate.',
      ],
    },
    {
      tab: 'seafarers',
      title: 'Gold and fog',
      lines: [
        'A gold field pays any resource you choose: 1 per settlement, 2 per city.',
        'Fog hides tiles. A road or ship touching a fog tile reveals it; land pays the builder one card of what it produces.',
      ],
    },
    {
      tab: 'seafarers',
      title: 'Icebergs',
      lines: ['When an iceberg’s number rolls, it drifts one tile into open sea. A ship on the side it hits sinks.'],
    },
  ];
}

function tropics(view: GameView): HelpSection[] {
  return [
    {
      tab: 'tropics',
      title: 'Jungles',
      lines: [
        'A jungle pays discoveries instead of cards: 1 per settlement, 2 per city.',
        'Each discovery pays for one resource of a development card.',
      ],
    },
    {
      tab: 'tropics',
      title: 'Volcanoes',
      lines: [
        view.settings.volcanoGold
          ? 'A volcano pays like gold when its number rolls, then erupts.'
          : 'A volcano pays nothing in this room; it only erupts.',
        'An eruption rolls a die for a corner: a settlement there is lost and a city drops to a settlement.',
        'The robber on a volcano stops it erupting.',
      ],
    },
  ];
}

const LODESTONE: HelpSection = {
  tab: 'cartographers',
  title: 'Lodestone',
  lines: [
    'A sixth resource from moor tiles. It is produced, stolen, discarded, traded, and taken by cards like the others, and has its own 2:1 harbor.',
  ],
};

/** Cartographers' standard rules (Variant 1; see shared/cartographers.ts). */
function scouting(view: GameView): HelpSection[] {
  const trains = !!view.board.trains?.length;
  const style = view.settings.pieceStyle;
  return [
    LODESTONE,
    {
      tab: 'cartographers',
      title: 'Two networks',
      lines: [
        'A network is your settlements, cities, and watchtowers joined by your roads and ships. Paths don’t join anything, and another player’s building cuts a network.',
        'Only your best two networks count. 7+2 means 7 points count and 2 don’t.',
        'Cards, awards, and bonus points always count.',
      ],
    },
    {
      tab: 'cartographers',
      title: 'Paths',
      piece: 'path',
      cost: BUILD_COSTS.path,
      facts: ['Temporary'],
      lines: [
        'A temporary road: build on from it, or settle at its end.',
        'It does not count for Longest Road, joins no network, and uses no road piece.',
        'Two players’ paths may share an edge. A path may not share with a road or anything else.',
        'All your paths disappear when you next build a settlement, city, lookout, or watchtower. What you built stays.',
      ],
    },
    {
      tab: 'cartographers',
      title: 'Lookouts',
      piece: 'lookout',
      style,
      cost: BUILD_COSTS.relay,
      facts: ['4 each', 'No points'],
      lines: [
        'Goes on an edge joined to your road. It is also a road, and counts for Longest Road.',
        'No settlement or city at either end, then or later, and no two lookouts (anyone’s) may share a corner.',
        'It earns 1 card from the tile on each side. Beside a desert or water it earns 2 from the other side instead.',
        'On a harbor’s edge it gives you that harbor’s rate.',
        ...(trains ? ['With the candy train running along its edge, it takes 1 card off the train.'] : []),
      ],
    },
    {
      tab: 'cartographers',
      title: 'Watchtowers',
      piece: 'watchtower',
      style,
      cost: BUILD_COSTS.watchtower,
      facts: ['Upgrades a lookout', '1 point'],
      lines: [
        'It earns 1 card from each of the four tiles around it: both sides and both ends.',
        'Beside a desert or water it earns 2 from the other side.',
        ...(trains ? ['With the candy train passing either of its ends, it takes 1 card off the train.'] : []),
      ],
    },
    {
      tab: 'cartographers',
      title: 'Charting',
      cost: BUILD_COSTS.survey,
      facts: ['Once per tile'],
      lines: [
        'On your turn after the roll, chart any tile with a number.',
        'The tile gains 5 random dots: a 6 or an 8, or two smaller numbers. Never a number it already has.',
        'The robber blocks every number on its tile, for lookouts and watchtowers too.',
        view.settings.chartSpecial
          ? 'In this room gold fields and volcanoes can be charted too.'
          : 'Gold fields and volcanoes can’t be charted in this room.',
      ],
    },
  ];
}

function cartographers(view: GameView): HelpSection[] {
  if (scoutRules(view)) return scouting(view);
  return [
    LODESTONE,
    {
      tab: 'cartographers',
      title: 'Relay stations',
      lines: [
        'Cost: 1 lodestone, 1 grain, 1 lumber. 4 each. No points.',
        'Goes on an edge joined to your road, like a road, and counts toward Longest Road. It reveals fog like a road.',
        'No settlement or city at either end, and no two relay stations (anyone’s) may share a corner. A settlement can’t later go at a relay station’s end.',
        'When a tile beside it rolls, it earns 1 card from that tile, even with the robber on it. On a coast it earns from its one land tile.',
        'On a harbor’s edge it gives you that harbor’s rate, as a settlement there would. Beside the harbor edge it does not.',
      ],
    },
    {
      tab: 'cartographers',
      title: 'Charting',
      lines: [
        `On your turn after the roll, pay ${BUILD_COSTS.chart.lodestone} lodestone to chart any tile with a number.`,
        'A charted number steps toward 7 (5 becomes 6, 12 becomes 11). Once it is a 6, the tile gains a 2; once an 8, a 12.',
        'A second number stops at 5 or 9 and a third at 4 or 10, so a fully charted tile pays on 6, 5, 4 or 8, 9, 10.',
        'The robber blocks only a tile’s most likely number: a robbed 6, 5, 4 tile still pays on 5 and 4.',
        view.settings.chartSpecial
          ? 'In this room gold fields and volcanoes can be charted too. A robbed volcano still erupts on its other numbers.'
          : 'Gold fields and volcanoes can’t be charted in this room.',
      ],
    },
    {
      tab: 'cartographers',
      title: 'Megacities',
      lines: [
        'Cost: 3 lodestone, 1 brick, 1 grain. It replaces one of your cities: 3 points, and 3 cards each time a tile beside it rolls.',
        'Only a city beside a tile charted to two or more numbers (6, 2 or 8, 12 or 3, 5, 6 …) can become one. A tile with one number, even a charted 6, isn’t enough.',
        'A volcano erupting toward a megacity makes it a city again.',
      ],
    },
    {
      tab: 'cartographers',
      title: 'Splitting a tile',
      lines: [
        `On your turn after the roll, pay ${BUILD_COSTS.split.lodestone} lodestone and 1 card of another resource (not lodestone) to split a resource tile. It then pays either one.`,
        'Everyone who collects from it (settlements, cities, relay stations) picks which, card by card, like gold. Players who build there later pick too.',
        'A tile can be split once.',
      ],
    },
    {
      tab: 'cartographers',
      title: 'Peeking under the fog',
      lines: [
        'On your turn after the roll, pay 1 lodestone to see what one fog tile hides.',
        'Only you see it: the tile shows faintly through the fog with a purple ring. Everyone sees which tile you peeked at.',
        'A peek can’t be undone. The tile is still revealed the usual way, by building next to it. Every fog tile shows what it hid when the game ends.',
      ],
    },
  ];
}

/** The candy train, on a board that has one. */
function candyTrain(view: GameView): HelpSection[] {
  if (!view.board.trains?.length) return [];
  return [
    {
      tab: 'base',
      title: 'The candy train',
      lines: [
        'When a train’s number is rolled it arrives with one random card for every pick, plus 2 more.',
        'Each settlement on its track takes 1 card and each city 2, in order from the start station.',
        'Cards left over go back to the bank. The robber does not stop the train.',
      ],
    },
  ];
}

/** Every rules tab's sections, worded for this room's settings. */
export function ruleSections(view: GameView): HelpSection[] {
  return [
    ...base(view),
    ...candyTrain(view),
    ...northPole(view),
    ...seafarers(),
    ...tropics(view),
    ...cartographers(view),
  ];
}

/** The North Pole, when the room has it. */
function northPole(view: GameView): HelpSection[] {
  if (!view.northPole) return [];
  return [
    {
      tab: 'base',
      title: 'The North Pole',
      lines: [
        `Santa lives on the North Pole tile, number ${view.northPole.number}. Nobody may build on its corners, and it pays nothing.`,
        'When you roll its number, pick another player’s settlement or city. Santa flies there and gives its owner one random card of wood, brick, wool, grain, or ore from the bank.',
      ],
    },
  ];
}
