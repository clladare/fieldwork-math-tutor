import { secondaryCourses } from './secondary-courses.js';
import { calculusCourses } from './calculus-courses.js';

// Stored grade numbers remain stable. Upper-level numbers identify courses.
const courseNames = [
  'Algebra I',
  'Geometry',
  'Algebra II',
  'Precalculus',
  'Calculus AB',
  'Calculus BC',
];
export const levels = Object.freeze(
  [...Array.from({ length: 8 }, (_, index) => `Grade ${index + 1}`), ...courseNames].map(
    (label, index) => Object.freeze({ id: index + 1, label })
  )
);
export const MAX_LEVEL = levels.length;
const isLevel = (n) => Number.isInteger(n) && n >= 1 && n <= MAX_LEVEL;
export const isPracticeResetId = (id) =>
  typeof id === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);
const int = (low, high) => low + Math.floor(Math.random() * (high - low + 1));
const pick = (values) => values[int(0, values.length - 1)];
const gradeNumber = (value) => Math.min(MAX_LEVEL, Math.max(1, Math.floor(Number(value)) || 1));
export const levelLabel = (value) => levels[gradeNumber(value) - 1].label;

// Old quiz results omitted 'passed'. A recorded grade above the Grade 1 floor
// was only awarded after a pass in those versions.
export function normalizePlacement(placement) {
  const grade = typeof placement === 'number' ? placement : placement?.grade;
  if (!isLevel(grade)) return null;
  const passed = placement?.passed;
  if (passed !== undefined && typeof passed !== 'boolean') return null;
  if (passed === true || (passed === undefined && grade > 1)) return { grade, passed: true };
  return { grade: 1, passed: false };
}

// Independent quiz passes from multiple tabs or devices can only raise the
// best demonstrated grade for the same instructor reset.
export function mergeResetPasses(target, source) {
  let changed = false;
  for (const [id, grade] of Object.entries(source ?? {})) {
    if (isPracticeResetId(id) && isLevel(grade) && (!isLevel(target[id]) || grade > target[id])) {
      target[id] = grade;
      changed = true;
    }
  }
  return changed;
}

export function practiceCeiling(placement, assignment = null, resetPasses = {}) {
  const assigned = assignment?.level;
  if (isLevel(assigned)) return assigned;
  if (assigned === null && isLevel(assignment.baselineLevel)) {
    const passed = isPracticeResetId(assignment.resetId) ? resetPasses?.[assignment.resetId] : null;
    return isLevel(passed)
      ? Math.max(assignment.baselineLevel, Math.min(MAX_LEVEL, passed + 1))
      : assignment.baselineLevel;
  }
  const result = normalizePlacement(placement);
  return result?.passed ? Math.min(MAX_LEVEL, result.grade + 1) : 1;
}
const gcd = (a, b) => (b === 0 ? Math.abs(a) : gcd(b, a % b));

function fraction(n, d) {
  const factor = gcd(n, d);
  return d / factor === 1 ? String(n / factor) : `${n / factor}/${d / factor}`;
}

function piMultiple(n, d = 1) {
  const [num, den] = fraction(n, d).split('/');
  const coeff = num === '1' ? '' : num === '-1' ? '−' : num;
  return coeff + 'π' + (den ? '/' + den : '');
}

function task(prompt, expression, answer, hint, steps, extra = {}) {
  return { prompt, expression, answer: String(answer), hint, steps, ...extra };
}

const skills = [
  [],
  [
    [
      'addition',
      'Adding within 20',
      (easy) => {
        const a = int(2, easy ? 5 : 9),
          b = int(1, easy ? 4 : 9);
        return task(
          'What is the sum?',
          `${a} + ${b}`,
          a + b,
          'Start at the first number and count forward.',
          [`Start at ${a} and count forward ${b} times.`, `You land on ${a + b}.`]
        );
      },
    ],
    [
      'subtraction',
      'Taking away',
      (easy) => {
        const a = int(5, easy ? 9 : 18),
          b = int(1, a - 2);
        return task(
          'How many remain?',
          `${a} − ${b}`,
          a - b,
          'Draw a dot for each one, then cross out the ones taken away.',
          [`Draw ${a} dots and cross out ${b}.`, `Count the ${a - b} dots that remain.`]
        );
      },
    ],
    [
      'tens-ones',
      'Tens and ones',
      (easy) => {
        const tens = int(1, easy ? 3 : 9),
          ones = int(1, 9);
        return task(
          `Gia has ${tens} group${tens === 1 ? '' : 's'} of ten counters and ${ones} loose counters. How many counters does she have?`,
          '',
          tens * 10 + ones,
          'Each full group contributes ten.',
          [
            `${tens} groups of ten give ${tens * 10}.`,
            `Add ${ones} ones to get ${tens * 10 + ones}.`,
          ],
          { unit: 'counter' }
        );
      },
    ],
    [
      'length',
      'Measuring length',
      (easy) => {
        const a = int(2, easy ? 5 : 8),
          b = int(2, easy ? 4 : 9);
        return task(
          `Two ribbons are ${a} cm and ${b} cm long. They touch end to end. How many centimeters long are they together?`,
          '',
          a + b,
          'Draw the ribbons in a line and combine their lengths.',
          [`Add ${a} cm and ${b} cm.`, `The combined length is ${a + b} cm.`],
          { unit: 'cm' }
        );
      },
    ],
  ],
  [
    [
      'two-digit-sums',
      'Two-digit addition',
      (easy) => {
        const a = int(11, 45),
          b = easy ? int(1, 4) * 10 : int(17, 49);
        const tens = Math.floor(b / 10) * 10,
          ones = b % 10;
        return task(
          'Find the sum.',
          `${a} + ${b}`,
          a + b,
          'Split the second number into tens and ones.',
          [
            `Adding the tens gives ${a} + ${tens} = ${a + tens}.`,
            `Adding the ones gives ${a + tens} + ${ones} = ${a + b}.`,
          ]
        );
      },
    ],
    [
      'two-digit-differences',
      'Two-digit subtraction',
      (easy) => {
        const a = int(57, 96),
          b = easy ? int(1, 4) * 10 : int(14, 48),
          tens = Math.floor(b / 10) * 10;
        return task(
          'Find the difference.',
          `${a} − ${b}`,
          a - b,
          'Subtract the tens first, then the ones.',
          [`${a} − ${tens} = ${a - tens}.`, `${a - tens} − ${b % 10} = ${a - b}.`]
        );
      },
    ],
    [
      'coins',
      'Counting money',
      (easy) => {
        const d = int(1, easy ? 3 : 6),
          n = int(1, easy ? 2 : 5);
        return task(
          `How many cents are ${d} dime${d === 1 ? '' : 's'} and ${n} nickel${n === 1 ? '' : 's'} worth?`,
          '',
          d * 10 + n * 5,
          'A dime is worth 10 cents and a nickel is worth 5 cents.',
          [
            `The dimes are worth ${d * 10} cents. The nickels are worth ${n * 5} cents.`,
            `Together they are worth ${d * 10 + n * 5} cents.`,
          ],
          { unit: 'cent' }
        );
      },
    ],
    [
      'arrays',
      'Rows and columns',
      (easy) => {
        const r = int(2, easy ? 3 : 5),
          c = int(2, easy ? 4 : 5);
        return task(
          `A tray has ${r} rows with ${c} cups in each row. How many cups are there?`,
          '',
          r * c,
          'Draw the rows and count an equal group for each one.',
          [
            `Put ${c} cups in each of ${r} rows.`,
            `${Array(r).fill(c).join(' + ')} = ${r * c} cups.`,
          ],
          { unit: 'cup' }
        );
      },
    ],
  ],
  [
    [
      'products',
      'Multiplication facts',
      (easy) => {
        const a = easy ? pick([2, 5, 10]) : int(3, 10),
          b = int(2, 10);
        return task(
          'Find the product.',
          `${a} × ${b}`,
          a * b,
          'Picture equal groups or draw a rectangular array.',
          [`Make ${a} equal groups of ${b}.`, `Count by ${b} for ${a} groups to reach ${a * b}.`]
        );
      },
    ],
    [
      'sharing',
      'Equal sharing',
      (easy) => {
        const a = int(2, easy ? 4 : 10),
          b = int(2, easy ? 5 : 10);
        return task(
          `Share ${a * b} cards equally among ${a} players. How many cards does each player get?`,
          '',
          b,
          'What number multiplied by the number of players gives the total?',
          [
            `Divide ${a * b} cards by ${a} players.`,
            `${a} × ${b} = ${a * b}, so each player gets ${b} cards.`,
          ],
          { unit: 'card' }
        );
      },
    ],
    [
      'parts',
      'Fractions of a whole',
      (easy) => {
        const d = pick(easy ? [2, 4] : [3, 4, 6, 8]),
          n = int(1, d - 1);
        return task(
          `A strip is divided into ${d} equal parts. If ${n} ${n === 1 ? 'part is' : 'parts are'} shaded, what fraction of the whole strip is shaded?`,
          '',
          fraction(n, d),
          'Put the shaded count above the total count.',
          [
            `There are ${d} equal parts in the whole strip.`,
            `${n} shaded out of ${d} gives ${n}/${d}.`,
          ]
        );
      },
    ],
    [
      'area',
      'Area of a rectangle',
      (easy) => {
        const a = int(2, easy ? 4 : 9),
          b = int(2, easy ? 5 : 9);
        return task(
          `A rectangle is ${a} cm long and ${b} cm wide. What is its area in square centimeters?`,
          '',
          a * b,
          'Imagine covering each row with unit squares.',
          [`Area = length × width.`, `${a} × ${b} = ${a * b} square centimeters.`],
          { unit: 'cm²' }
        );
      },
    ],
  ],
  [
    [
      'multi-products',
      'Multiplying larger numbers',
      (easy) => {
        const a = int(12, easy ? 24 : 89),
          b = int(2, easy ? 4 : 9),
          tens = Math.floor(a / 10) * 10;
        return task(
          'Find the product.',
          `${a} × ${b}`,
          a * b,
          'Split the two-digit factor into tens and ones.',
          [
            `Multiplying the two parts gives ${tens} × ${b} = ${tens * b} and ${a % 10} × ${b} = ${(a % 10) * b}.`,
            `Their sum is ${tens * b} + ${(a % 10) * b} = ${a * b}.`,
          ]
        );
      },
    ],
    [
      'like-fractions',
      'Adding like fractions',
      (easy) => {
        const d = pick(easy ? [4, 8] : [5, 6, 8, 10, 12]),
          a = int(1, d - 2),
          b = int(1, d - a - 1);
        return task(
          'Add the fractions.',
          `${a}/${d} + ${b}/${d}`,
          fraction(a + b, d),
          'The pieces are the same size. Combine the numerators.',
          [
            `Keep ${d} as the denominator and add ${a} + ${b}.`,
            `The sum is ${a + b}/${d}, which equals ${fraction(a + b, d)}.`,
          ]
        );
      },
    ],
    [
      'perimeter',
      'Perimeter',
      (easy) => {
        const a = int(4, easy ? 9 : 19),
          b = int(2, easy ? 6 : 12);
        return task(
          `A rectangular garden is ${a} m long and ${b} m wide. How many meters of fencing go around it?`,
          '',
          2 * (a + b),
          'The rectangle has two sides of each length.',
          [
            `One long side plus one short side measures ${a + b} m.`,
            `Double that to get ${2 * (a + b)} m around the garden.`,
          ],
          { unit: 'm' }
        );
      },
    ],
    [
      'conversions',
      'Measurement conversions',
      (easy) => {
        const m = int(2, easy ? 4 : 9),
          cm = easy ? 0 : int(1, 9) * 5;
        return task(
          `A rope measures ${m} meters${cm ? ' and ' + cm + ' centimeters' : ''}. How many centimeters is that?`,
          '',
          100 * m + cm,
          'Each meter is 100 centimeters.',
          [
            `${m} meters is ${100 * m} cm.`,
            `Combine with the remaining ${cm} cm to get ${m * 100 + cm} cm.`,
          ],
          { unit: 'cm' }
        );
      },
    ],
  ],
  [
    [
      'decimals',
      'Adding decimals',
      (easy) => {
        const a = int(14, 78) * (easy ? 10 : 1),
          b = int(12, 94) * (easy ? 10 : 1);
        const fmt = (cents) => (cents / 100).toFixed(easy ? 1 : 2);
        return task(
          'Add the decimals.',
          `${fmt(a)} + ${fmt(b)}`,
          fmt(a + b),
          'Line up the decimal points before adding.',
          [
            `In hundredths, the addends are ${a} and ${b}.`,
            `${a + b} hundredths equals ${fmt(a + b)}.`,
          ]
        );
      },
    ],
    [
      'fraction-products',
      'Multiplying fractions',
      (easy) => {
        const b = pick([3, 4, 5, 6]),
          d = pick([3, 4, 5, 8]),
          a = easy ? 1 : int(1, b - 1),
          c = int(1, d - 1);
        return task(
          'Multiply the fractions.',
          `${a}/${b} × ${c}/${d}`,
          fraction(a * c, b * d),
          'Multiply the numerators, then multiply the denominators.',
          [
            `The product is (${a} × ${c})/(${b} × ${d}) = ${a * c}/${b * d}.`,
            `In simplest form this is ${fraction(a * c, b * d)}.`,
          ]
        );
      },
    ],
    [
      'volume',
      'Volume of a box',
      (easy) => {
        const a = int(2, easy ? 4 : 9),
          b = int(2, easy ? 4 : 8),
          c = int(2, easy ? 3 : 7);
        return task(
          `A box is ${a} cm long, ${b} cm wide, and ${c} cm high. What is its volume in cubic centimeters?`,
          '',
          a * b * c,
          'Find the number of unit cubes in one layer, then count the layers.',
          [
            `One layer contains ${a} × ${b} = ${a * b} cubes.`,
            `${c} layers of ${a * b} cubes give ${a * b * c} cubic centimeters.`,
          ],
          { unit: 'cm³' }
        );
      },
    ],
    [
      'expressions',
      'Grouping and operations',
      (easy) => {
        const a = int(2, easy ? 4 : 8),
          b = int(3, easy ? 7 : 16),
          c = int(2, easy ? 5 : 12);
        return task(
          'Evaluate the expression.',
          `${a} × (${b} + ${c})`,
          a * (b + c),
          'Begin with the operation inside the parentheses.',
          [`${b} + ${c} = ${b + c}.`, `Multiplying gives ${a} × ${b + c} = ${a * (b + c)}.`]
        );
      },
    ],
  ],
  [
    [
      'unit-rate',
      'Unit rates',
      (easy) => {
        const a = int(2, easy ? 4 : 8),
          b = int(2, easy ? 5 : 13);
        return task(
          `${a} identical notebooks cost $${a * b}. How many dollars does one notebook cost?`,
          '',
          b,
          'Divide the total cost by the number of notebooks.',
          [`The unit rate is $${a * b} ÷ ${a}.`, `Each notebook costs $${b}.`],
          { unit: 'dollar' }
        );
      },
    ],
    [
      'percent',
      'Percent of a quantity',
      (easy) => {
        const p = pick(easy ? [10, 50] : [15, 20, 25, 35, 40, 60, 75]),
          n = int(1, 8) * 20;
        return task(
          'Find the amount.',
          `${p}% of ${n}`,
          (n * p) / 100,
          'Turn the percent into a fraction out of 100, then multiply.',
          [`${p}% = ${p}/100.`, `${p} × ${n} ÷ 100 = ${(n * p) / 100}.`]
        );
      },
    ],
    [
      'fraction-division',
      'Dividing fractions',
      (easy) => {
        const a = int(1, easy ? 2 : 5),
          b = int(3, 8),
          c = easy ? 1 : int(2, 5),
          d = int(3, 8);
        return task(
          'Divide the fractions.',
          `${a}/${b} ÷ ${c}/${d}`,
          fraction(a * d, b * c),
          'Multiply by the reciprocal of the divisor.',
          [
            `Turn division into ${a}/${b} × ${d}/${c}.`,
            `The product is ${a * d}/${b * c}, or ${fraction(a * d, b * c)}.`,
          ]
        );
      },
    ],
    [
      'mean',
      'Mean of a data set',
      (easy) => {
        const center = int(6, easy ? 10 : 23),
          a = int(1, 4),
          b = int(1, 5),
          vals = [center - a, center + b, center + a, center - b];
        return task(
          'Find the mean of these four numbers.',
          vals.join(',   '),
          center,
          'Add all four numbers and divide by four.',
          [`${vals.join(' + ')} = ${center * 4}.`, `${center * 4} ÷ 4 = ${center}.`]
        );
      },
    ],
  ],
  [
    [
      'integers',
      'Signed numbers',
      (easy) => {
        const a = int(3, easy ? 8 : 25),
          b = int(2, easy ? 7 : 19);
        return task(
          'Find the difference.',
          `−${a} − ${b}`,
          -a - b,
          'On a number line, subtracting a positive number moves you left.',
          [`Start at −${a} and move ${b} places left.`, `The result is −${a + b}.`]
        );
      },
    ],
    [
      'equations',
      'Two-step equations',
      (easy) => {
        const a = int(2, easy ? 3 : 8),
          x = int(2, easy ? 5 : 14),
          b = int(1, easy ? 4 : 15);
        return task(
          'Solve for x.',
          `${a}x + ${b} = ${a * x + b}`,
          x,
          'Undo the addition before undoing the multiplication.',
          [
            `Subtract ${b} from each side to get ${a}x = ${a * x}.`,
            `Divide each side by ${a} to get x = ${x}.`,
          ],
          { variable: 'x' }
        );
      },
    ],
    [
      'scale',
      'Scale drawings',
      (easy) => {
        const a = int(2, easy ? 5 : 12),
          b = int(3, easy ? 6 : 14);
        return task(
          `On a map, 1 cm represents ${a} km. Two towns are ${b} cm apart on the map. How many kilometers apart are they?`,
          '',
          a * b,
          'Use the same scale for every centimeter of map distance.',
          [
            `Each of the ${b} centimeters represents ${a} km.`,
            `The real distance is ${b} × ${a} = ${a * b} km.`,
          ],
          { unit: 'km' }
        );
      },
    ],
    [
      'probability',
      'Probability',
      (easy) => {
        const red = int(2, easy ? 4 : 9),
          blue = int(2, easy ? 5 : 8);
        return task(
          `A bag contains ${red} red tiles and ${blue} blue tiles. You pick one tile at random. What fraction describes the chance it is red?`,
          '',
          fraction(red, red + blue),
          'Count the favorable outcomes and divide by the number of possible outcomes.',
          [
            `There are ${red + blue} tiles altogether, including ${red} red ones.`,
            `P(red) = ${red}/${red + blue} = ${fraction(red, red + blue)}.`,
          ]
        );
      },
    ],
  ],
  [
    [
      'linear',
      'Linear equations',
      (easy) => {
        const a = int(3, easy ? 5 : 9),
          c = int(1, a - 1),
          x = int(2, easy ? 5 : 11),
          b = int(1, easy ? 3 : 10),
          d = (a - c) * x + b;
        return task(
          'Solve for x.',
          `${a}x + ${b} = ${c === 1 ? '' : c}x + ${d}`,
          x,
          'Collect the variable terms on one side and constants on the other.',
          [
            `Subtract ${c}x and ${b} from both sides to get ${a - c}x = ${d - b}.`,
            `Divide by ${a - c} to get x = ${x}.`,
          ],
          { variable: 'x' }
        );
      },
    ],
    [
      'slope',
      'Slope between points',
      (easy) => {
        const x = int(0, 4),
          y = int(1, 7),
          run = int(2, easy ? 3 : 6),
          rise = easy ? run * int(1, 3) : pick([-1, 1]) * int(1, 10);
        return task(
          'Find the slope of the line through these points.',
          `(${x}, ${y})   and   (${x + run}, ${y + rise})`,
          fraction(rise, run),
          'Slope is the change in y divided by the change in x.',
          [
            `The change in y is ${y + rise} − ${y} = ${rise}. The change in x is ${x + run} − ${x} = ${run}.`,
            `Slope = ${rise}/${run} = ${fraction(rise, run)}.`,
          ],
          { variable: 'm' }
        );
      },
    ],
    [
      'right-triangles',
      'Right triangles',
      (easy) => {
        const [a, b, c] = pick(
            easy
              ? [[3, 4, 5]]
              : [
                  [3, 4, 5],
                  [5, 12, 13],
                  [8, 15, 17],
                ]
          ),
          k = int(1, easy ? 3 : 5);
        return task(
          `A right triangle has legs of ${a * k} cm and ${b * k} cm. How many centimeters long is its hypotenuse?`,
          '',
          c * k,
          'Use the Pythagorean theorem with the two legs as a and b.',
          [
            `c² = ${a * k}² + ${b * k}² = ${(c * k) ** 2}.`,
            `The positive square root is ${c * k} cm.`,
          ],
          { unit: 'cm' }
        );
      },
    ],
    [
      'roots',
      'Square roots',
      (easy) => {
        const a = int(easy ? 3 : 8, easy ? 10 : 20);
        return task(
          'Find the principal square root.',
          `√${a * a}`,
          a,
          'Which positive number multiplied by itself gives the number under the radical?',
          [`${a} × ${a} = ${a * a}.`, `The principal square root of ${a * a} is ${a}.`]
        );
      },
    ],
  ],
  ...secondaryCourses({ int, pick, fraction, piMultiple, task }),
  ...calculusCourses({ int, pick, fraction, piMultiple, task }),
];

export function gradeSkills(grade) {
  return skills[gradeNumber(grade)].map(([id, label]) => ({ id, label }));
}

export function makeProblem(grade, options = {}) {
  grade = gradeNumber(grade);
  const available = skills[grade];
  const candidates = available.filter(([id]) => id !== options.excludeSkill);
  const index = Math.max(0, Math.floor(options.sequence)) || 0;
  const chosen =
    available.find(([id]) => id === options.skill) ??
    (Number.isFinite(options.sequence) ? candidates[index % candidates.length] : pick(candidates));
  const [skill, skillLabel, build] = chosen;
  const id =
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return { id, grade, skill, skillLabel, ...build(options.difficulty === 'support') };
}

const units = {
  cm: /\s*(?:cm|centimeters?|centimetres?)$/i,
  m: /\s*(?:m|meters?|metres?)$/i,
  km: /\s*(?:km|kilometers?|kilometres?)$/i,
  'cm²': /\s*(?:cm(?:²|\^?2)|sq\.?\s*cm|square centimet(?:er|re)s?)$/i,
  'cm³': /\s*(?:cm(?:³|\^?3)|cu\.?\s*cm|cubic centimet(?:er|re)s?)$/i,
  cent: /\s*(?:¢|cents?)$/i,
  dollar: /\s*(?:dollars?|usd)$/i,
  counter: /\s*counters?$/i,
  cup: /\s*cups?$/i,
  card: /\s*cards?$/i,
  hour: /\s*(?:h|hrs?|hours?)$/i,
  day: /\s*days?$/i,
  cell: /\s*cells?$/i,
  degree: /\s*(?:°|degrees?)$/i,
  radian: /\s*(?:rad|radians?)$/i,
  'm²': /\s*(?:m(?:²|\^?2)|sq\.?\s*m|square met(?:er|re)s?)$/i,
};

const vulgarFractions = {
  '½': '1/2',
  '⅓': '1/3',
  '⅔': '2/3',
  '¼': '1/4',
  '¾': '3/4',
  '⅕': '1/5',
  '⅖': '2/5',
  '⅗': '3/5',
  '⅘': '4/5',
  '⅙': '1/6',
  '⅚': '5/6',
  '⅛': '1/8',
  '⅜': '3/8',
  '⅝': '5/8',
  '⅞': '7/8',
};

// Reduce the input to an exact rational. Tolerance-based comparison would
// silently pass rounding errors in fraction and decimal exercises.
function readRational(input) {
  let value = input
    .trim()
    .replace(/[−–]/g, '-')
    .replace(/⁄/g, '/')
    .replace(/[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]/g, (glyph) => ' ' + vulgarFractions[glyph])
    .trim()
    .replace(/\s*\/\s*/g, '/')
    .replace(/^([+-])\s+/, '$1');
  if (value.includes(',')) {
    if (!/^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(value)) return null;
    value = value.replaceAll(',', '');
  }
  const parts = /^([+-]?)(?:(\d+)\s+)?(\d+)\/(\d+)$/.exec(value);
  if (parts) {
    const denominator = BigInt(parts[4]);
    if (denominator === 0n) return null;
    const numerator = BigInt(parts[2] ?? '0') * denominator + BigInt(parts[3]);
    return [parts[1] === '-' ? -numerator : numerator, denominator];
  }
  const decimal = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(value);
  if (!decimal || !(decimal[2] || decimal[3])) return null;
  const numerator = BigInt((decimal[2] || '0') + (decimal[3] || ''));
  return [decimal[1] === '-' ? -numerator : numerator, 10n ** BigInt(decimal[3]?.length ?? 0)];
}

function sameRational(left, right) {
  return !!left && !!right && left[0] * right[1] === right[0] * left[1];
}

// Read the coefficient without approximating π, accepting both 2π/3 and (2/3)π.
function piCoefficient(input) {
  const compact = input
    .toLowerCase()
    .replace(/pi/g, 'π')
    .replace(/[−–]/g, '-')
    .replace(/\s+/g, '')
    .replace(/[×·]/g, '*');
  const parts = /^([^π]*)π(?:\/(\d+))?$/.exec(compact);
  if (!parts) return null;
  let token = parts[1];
  if (token.endsWith('*')) {
    token = token.slice(0, -1);
    if (!token || token === '-' || token === '+') return null;
  }
  const parenthesized = /^([+-]?)\(([^()]+)\)$/.exec(token);
  const outerSign = parenthesized?.[1] === '-' ? -1n : 1n;
  token = parenthesized?.[2] ?? token;
  if (token === '' || token === '+' || token === '-') token += '1';
  const value = readRational(token);
  const divisor = BigInt(parts[2] ?? '1');
  return value && divisor !== 0n ? [outerSign * value[0], value[1] * divisor] : null;
}

function numberList(value, type, unit) {
  const content = value.trim();
  const wrap = type === 'set' ? /^\{(.*)\}$/ : /^\((.*)\)$/;
  const parts = (wrap.exec(content)?.[1] ?? content).split(/\s*[,;]\s*/);
  return parts.map((item) => readRational(unit ? item.replace(unit, '') : item));
}

function convergenceLabel(value) {
  const label = value.toLowerCase().replace(/[.!]$/, '').trim().replace(/\s+/g, ' ');
  for (const [canonical, equivalents] of [
    [
      'absolutely convergent',
      ['absolute convergence', 'converges absolutely', 'absolutely converges'],
    ],
    [
      'conditionally convergent',
      ['conditional convergence', 'converges conditionally', 'conditionally converges'],
    ],
    ['divergent', ['diverges', 'divergence']],
  ]) {
    if (label === canonical || equivalents.includes(label)) return canonical;
  }
  return null;
}

export function checkAnswer(problem, text) {
  if (text === null || text === undefined || String(text).length > 100) return false;
  let value = String(text).trim();
  if (problem.variable && value.toLowerCase().startsWith(problem.variable.toLowerCase())) {
    const [name, ...sides] = value.split('=');
    if (sides.length !== 1 || name.trim().toLowerCase() !== problem.variable) return false;
    value = sides[0].trim();
  }
  const unit = units[problem.unit];
  if (unit) value = value.replace(unit, '').trim();
  if (problem.unit === 'dollar') value = value.replace(/^\$\s*/, '');
  const target = String(problem.answer);
  if (problem.answerType === 'pi') return sameRational(piCoefficient(target), piCoefficient(value));
  if (problem.answerType === 'classification') return target === convergenceLabel(value);
  if (problem.answerType === 'pair' || problem.answerType === 'set') {
    const expected = numberList(target, problem.answerType, unit),
      given = numberList(value, problem.answerType, unit);
    if (given.length !== expected.length || given.some((n) => !n)) return false;
    if (problem.answerType === 'pair') return expected.every((n, i) => sameRational(n, given[i]));
    return expected.every((n) => given.some((candidate) => sameRational(n, candidate)));
  }
  return sameRational(readRational(target), readRational(value));
}

function recordFor(quiz, grade) {
  return quiz.records[grade] ?? { correctSkills: [], askedSkills: [], misses: 0 };
}

function requiredSkills(grade) {
  return grade === MAX_LEVEL ? 5 : grade >= 8 ? 3 : 2;
}

export function quizPlacement(quiz) {
  for (let grade = MAX_LEVEL; grade >= 1; grade--) {
    const correct = quiz?.records?.[grade]?.correctSkills;
    if (!Array.isArray(correct)) continue;
    const demonstrated = skills[grade].filter(([id]) => correct.includes(id));
    if (demonstrated.length >= requiredSkills(grade)) return { grade, passed: true };
  }
  return { grade: 1, passed: false };
}

function nextSkill(quiz, grade, previous) {
  const record = recordFor(quiz, grade);
  const available = skills[grade].map(([id]) => id);
  return (
    available.find((id) => !record.askedSkills.includes(id)) ??
    available.find((id) => id !== previous && !record.correctSkills.includes(id)) ??
    available.filter((id) => id !== previous)[quiz.count % (available.length - 1)]
  );
}

export function newQuiz(startGrade = 1) {
  const grade = gradeNumber(startGrade);
  return {
    grade,
    skill: skills[grade][0][0],
    misses: 0,
    count: 0,
    done: false,
    level: 1,
    probe: false,
    records: {},
    lastProblemId: null,
  };
}

// A miss immediately schedules a fresh, scaffolded problem on the same skill.
// A second miss on the diagnostic lowers the grade toward the last demonstrated
// level. Correct answers in different domains are required to raise placement.
export function advanceQuiz(quiz, problem, correct) {
  if (
    quiz.done ||
    quiz.lastProblemId === problem.id ||
    problem.grade !== quiz.grade ||
    problem.skill !== quiz.skill
  )
    return quiz;
  const current = recordFor(quiz, quiz.grade);
  const record = {
    askedSkills: [...new Set([...current.askedSkills, problem.skill])],
    correctSkills: correct
      ? [...new Set([...current.correctSkills, problem.skill])]
      : [...current.correctSkills],
    misses: current.misses + (correct ? 0 : 1),
  };
  const next = {
    ...quiz,
    records: { ...quiz.records, [quiz.grade]: record },
    count: quiz.count + 1,
    misses: quiz.misses + (correct ? 0 : 1),
    lastProblemId: problem.id,
    probe: false,
  };
  const mastered = record.correctSkills.length >= requiredSkills(quiz.grade);
  if (mastered) next.level = Math.max(quiz.level, quiz.grade);
  if (next.misses >= 5 || (mastered && quiz.grade === MAX_LEVEL) || next.count >= MAX_LEVEL * 4) {
    next.done = true;
    return next;
  }
  if (!correct && !quiz.probe) {
    next.probe = true;
    return next;
  }
  if (!correct) {
    // If a student starts too high, midpoint search leaves questions to try
    // prerequisite grades before the five-miss stopping point.
    next.grade = Math.max(next.level, Math.floor((quiz.grade + next.level) / 2));
  } else if (mastered) {
    next.grade = Math.min(MAX_LEVEL, quiz.grade + 1);
  }
  next.skill = nextSkill(next, next.grade, problem.skill);
  return next;
}
