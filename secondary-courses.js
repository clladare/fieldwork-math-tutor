export function secondaryCourses({ int, pick, fraction, piMultiple, task }) {
  const signed = (n) => (n < 0 ? `− ${-n}` : `+ ${n}`);
  const pair = (a, b) => `(${a}, ${b})`;
  const pointAnswer = { answerType: 'pair' };
  const degree = { unit: 'degree' };
  const algebraI = [
    [
      'linear-models',
      'Linear models',
      (easy) => {
        const fee = int(3, 9),
          rate = int(2, easy ? 4 : 8),
          hours = int(2, easy ? 4 : 9);
        return task(
          `A bike rental costs $${fee} plus $${rate} per hour. A rider paid $${fee + rate * hours}. How many hours did they rent the bike?`,
          '',
          hours,
          'Separate the fixed charge from the amount paid for time.',
          [
            `Subtract the $${fee} fixed charge to leave $${rate * hours}.`,
            `Divide by $${rate} per hour to get ${hours} hours.`,
          ],
          { unit: 'hour' }
        );
      },
    ],
    [
      'systems',
      'Linear systems',
      (easy) => {
        const x = int(1, easy ? 3 : 7),
          y = int(2, easy ? 5 : 10),
          k = easy ? 2 : int(2, 5);
        return task(
          'Solve the system. Give the ordered pair (x, y).',
          `x + y = ${x + y};  ${k}x + y = ${k * x + y}`,
          pair(x, y),
          'Subtract the first equation from the second to eliminate y.',
          [
            `Subtracting gives ${k - 1}x = ${(k - 1) * x}, so x = ${x}.`,
            `Then y = ${x + y} − ${x} = ${y}.`,
          ],
          pointAnswer
        );
      },
    ],
    [
      'quadratic-roots',
      'Factoring quadratics',
      (easy) => {
        const a = int(1, easy ? 3 : 7),
          b = int(a + 1, a + (easy ? 3 : 7));
        return task(
          'Find both roots. Write them as a set, in either order.',
          `x² − ${a + b}x + ${a * b} = 0`,
          `{${a}, ${b}}`,
          'Look for two integers whose product is the constant term and whose sum is the coefficient of x.',
          [
            `The left side factors as (x − ${a})(x − ${b}).`,
            `The product is zero when x = ${a} or x = ${b}.`,
          ],
          { answerType: 'set' }
        );
      },
    ],
    [
      'inequalities',
      'Linear inequalities',
      (easy) => {
        const c = int(2, 5),
          x = int(2, easy ? 5 : 12),
          b = int(1, 9),
          strict = !easy && pick([true, false]);
        return task(
          'Find the greatest integer x satisfying the inequality.',
          `${c}x + ${b} ${strict ? '<' : '≤'} ${c * x + b}`,
          x - (strict ? 1 : 0),
          'Isolate x, then check whether the endpoint is included.',
          [
            `Subtract ${b} and divide by ${c} to get x ${strict ? '<' : '≤'} ${x}.`,
            `The greatest allowed integer is ${x - (strict ? 1 : 0)}.`,
          ]
        );
      },
    ],
    [
      'exponential-growth',
      'Exponential growth',
      (easy) => {
        const start = int(2, 8) * 5,
          base = easy ? 2 : pick([2, 3]),
          n = int(2, easy ? 3 : 5);
        return task(
          `A culture starts with ${start} cells. Its population ${base === 2 ? 'doubles' : 'triples'} every hour. How many cells are there after ${n} hours?`,
          '',
          start * base ** n,
          'Multiply the starting amount by the same growth factor once for each hour.',
          [
            `The population after t hours is ${start} × ${base}ᵗ.`,
            `At ${n} hours it is ${start} × ${base ** n} = ${start * base ** n}.`,
          ],
          { unit: 'cell' }
        );
      },
    ],
    [
      'line-residual',
      'Residuals of a linear model',
      (easy) => {
        const m = int(2, 5),
          b = int(0, 8),
          x = int(2, easy ? 4 : 8),
          delta = pick([-1, 1]) * int(1, easy ? 2 : 6);
        return task(
          `At x = ${x}, the observed y is ${m * x + b + delta}. Find the residual, observed minus predicted.`,
          `Predicted y = ${m}x + ${b}`,
          delta,
          'First use the model to predict y at the specified x.',
          [
            `The prediction is ${m} × ${x} + ${b} = ${m * x + b}.`,
            `Observed minus predicted is ${m * x + b + delta} − ${m * x + b} = ${delta}.`,
          ]
        );
      },
    ],
  ];
  const geometry = [
    [
      'similarity',
      'Triangle similarity',
      (easy) => {
        const a = int(2, 6),
          b = int(3, 8),
          k = int(2, easy ? 3 : 6);
        return task(
          `Triangles ABC and DEF are similar in that order. AB = ${a}, DE = ${a * k}, and BC = ${b}. Find EF.`,
          '',
          b * k,
          'Match corresponding vertices, then find the scale factor.',
          [
            `AB corresponds to DE, so the scale factor is ${a * k}/${a} = ${k}.`,
            `BC corresponds to EF, giving EF = ${b} × ${k} = ${b * k}.`,
          ]
        );
      },
    ],
    [
      'circle-angles',
      'Inscribed angles',
      (easy) => {
        const a = int(3, easy ? 10 : 17) * 5,
          arc = 2 * a;
        return task(
          `An inscribed angle intercepts an arc measuring ${arc}°. How many degrees does the angle measure?`,
          '',
          a,
          'An inscribed angle measures half its intercepted arc.',
          [`The intercepted arc is ${arc}°.`, `Its half is ${a}°.`],
          degree
        );
      },
    ],
    [
      'rotations',
      'Coordinate rotations',
      (easy) => {
        const x = int(1, 6),
          y = int(x + 1, x + 5),
          turn = easy ? 90 : pick([90, 180, 270]);
        const rule = turn === 90 ? '(−y, x)' : turn === 180 ? '(−x, −y)' : '(y, −x)';
        const result = turn === 90 ? pair(-y, x) : turn === 180 ? pair(-x, -y) : pair(y, -x);
        return task(
          `Rotate ${pair(x, y)} counterclockwise ${turn}° about the origin. Give the image as an ordered pair.`,
          '',
          result,
          'Relate the turn to quarter-turns on the coordinate plane.',
          [`For this rotation, (x, y) maps to ${rule}.`, `Applying that rule gives ${result}.`],
          pointAnswer
        );
      },
    ],
    [
      'right-triangle-trig',
      'Right-triangle trigonometry',
      (easy) => {
        const [a, b, c] = easy
            ? [3, 4, 5]
            : pick([
                [3, 4, 5],
                [5, 12, 13],
                [7, 24, 25],
              ]),
          k = int(1, 4),
          cos = pick([true, false]);
        return task(
          `A right triangle has legs ${a * k} and ${b * k}. Angle θ is opposite the leg of length ${a * k}. Find ${cos ? 'cos' : 'sin'} θ as a fraction.`,
          '',
          fraction(cos ? b : a, c),
          'Find the hypotenuse, then choose the two sides in the requested ratio.',
          [
            `The Pythagorean theorem gives a hypotenuse of ${c * k}.`,
            `${cos ? 'Cosine is adjacent' : 'Sine is opposite'} over hypotenuse, giving ${fraction(cos ? b : a, c)}.`,
          ]
        );
      },
    ],
    [
      'circle-equations',
      'Equations of circles',
      (easy) => {
        const h = int(1, 7),
          k = int(2, 8),
          a = easy ? 1 : int(1, 3),
          r = 5 * a;
        return task(
          `A circle has center ${pair(h, k)} and passes through ${pair(h + 3 * a, k + 4 * a)}. Find r² in its standard equation.`,
          '',
          r * r,
          'The squared radius is the squared distance from the center to a point on the circle.',
          [
            `The horizontal and vertical differences are ${3 * a} and ${4 * a}.`,
            `r² = ${3 * a}² + ${4 * a}² = ${r * r}.`,
          ]
        );
      },
    ],
    [
      'solid-volume',
      'Volume of a cone',
      (easy) => {
        const r = int(2, easy ? 4 : 7),
          h = int(2, 7) * (easy ? 3 : 1);
        return task(
          `A cone has radius ${r} cm and height ${h} cm. Write its exact volume in cubic centimeters as a multiple of π.`,
          '',
          piMultiple(r * r * h, 3),
          'The volume is one third of the base area times the height.',
          [
            `The base area is ${r * r}π square centimeters.`,
            `The volume is (${r * r}π)(${h})/3 = ${piMultiple(r * r * h, 3)} cubic centimeters.`,
          ],
          { answerType: 'pi', unit: 'cm³' }
        );
      },
    ],
  ];
  const algebraII = [
    [
      'complex-products',
      'Complex multiplication',
      (easy) => {
        const a = int(1, 5),
          b = int(1, easy ? 3 : 6),
          c = int(1, 5),
          d = easy ? 1 : int(2, 5);
        return task(
          'Write the product in the form u + vi. Give the ordered pair (u, v).',
          `(${a} + ${b}i)(${c} − ${d}i)`,
          pair(a * c + b * d, b * c - a * d),
          'Expand the factors and replace i² with −1.',
          [
            `The real part is ${a * c} + ${b * d} = ${a * c + b * d}.`,
            `The imaginary coefficient is ${b * c} − ${a * d} = ${b * c - a * d}.`,
          ],
          pointAnswer
        );
      },
    ],
    [
      'polynomial-remainders',
      'Polynomial remainders',
      (easy) => {
        const a = int(1, 4),
          b = int(1, 6),
          c = int(1, 8),
          t = int(1, easy ? 2 : 4);
        return task(
          `Find the remainder when P(x) is divided by x − ${t}.`,
          `P(x) = ${a}x³ − ${b}x + ${c}`,
          a * t ** 3 - b * t + c,
          'The remainder theorem turns the division into a function evaluation.',
          [
            `The remainder equals P(${t}).`,
            `P(${t}) = ${a * t ** 3} − ${b * t} + ${c} = ${a * t ** 3 - b * t + c}.`,
          ]
        );
      },
    ],
    [
      'log-equations',
      'Logarithmic equations',
      (easy) => {
        const base = easy ? 2 : pick([2, 3, 5]),
          n = int(2, easy ? 3 : 4),
          shift = int(1, 8);
        return task(
          'Solve for x.',
          `log${'₀₁₂₃₄₅₆₇₈₉'[base]}(x − ${shift}) = ${n}`,
          base ** n + shift,
          'Rewrite the logarithmic equation as an exponential equation.',
          [
            `x − ${shift} = ${base} raised to ${n}, or ${base ** n}.`,
            `Thus x = ${base ** n + shift}, which makes the log input positive.`,
          ],
          { variable: 'x' }
        );
      },
    ],
    [
      'radical-equations',
      'Radical equations',
      (easy) => {
        const x = int(3, easy ? 6 : 12),
          a = int(1, x - 2),
          b = (x - a) ** 2 - x;
        return task(
          'Find the real solution. Check it in the original equation.',
          `√(x ${signed(b)}) = x − ${a}`,
          x,
          'Square both sides and keep only candidates with a nonnegative right side.',
          [
            `Squaring gives x ${signed(b)} = (x − ${a})², with candidates ${x} and ${2 * a + 1 - x}.`,
            `At x = ${2 * a + 1 - x}, the right side is ${a + 1 - x} and is negative. At x = ${x}, both sides equal ${x - a}.`,
          ],
          { variable: 'x' }
        );
      },
    ],
    [
      'inverse-functions',
      'Inverse functions',
      (easy) => {
        const a = int(2, 6),
          b = int(1, 6),
          x = int(1, easy ? 3 : 5),
          y = a * x ** 3 + b;
        return task(
          `Find f⁻¹(${y}).`,
          `f(x) = ${a}x³ + ${b}`,
          x,
          'Find the input that maps to the given output.',
          [
            `Subtract ${b} from ${y} and divide by ${a} to get x³ = ${x ** 3}.`,
            `The real cube root is ${x}.`,
          ]
        );
      },
    ],
    [
      'geometric-sequences',
      'Finite geometric sums',
      (easy) => {
        const a = int(1, 5),
          r = easy ? 2 : pick([2, 3]),
          n = int(3, easy ? 4 : 6),
          sum = (a * (r ** n - 1)) / (r - 1);
        return task(
          `A geometric sequence begins at ${a} and has common ratio ${r}. Find the sum of its first ${n} terms.`,
          '',
          sum,
          'Use the finite geometric sum or add the first terms directly.',
          [`Using S = a(rⁿ − 1)/(r − 1) gives ${a}(${r ** n} − 1)/${r - 1}.`, `The sum is ${sum}.`]
        );
      },
    ],
  ];
  const precalculus = [
    [
      'function-composition',
      'Composition and domains',
      (easy) => {
        const a = int(1, 8),
          b = int(2, easy ? 4 : 9);
        return task(
          'What is the smallest input in the real domain of f(g(x))?',
          `f(t) = √(t − ${a}),  g(x) = ${b}x`,
          fraction(a, b),
          'The radicand in the composite function must be nonnegative.',
          [`The radicand is ${b}x − ${a}.`, `Solving ${b}x − ${a} ≥ 0 gives x ≥ ${fraction(a, b)}.`]
        );
      },
    ],
    [
      'rational-holes',
      'Holes in rational graphs',
      (easy) => {
        const a = int(1, 6),
          b = int(2, 8),
          c = easy ? 1 : int(2, 5);
        return task(
          'Give the coordinates of the hole as an ordered pair.',
          `f(x) = [(x − ${a})(${c}x + ${b})] / (x − ${a})`,
          pair(a, c * a + b),
          'Identify the excluded input, then use the reduced function to find the missing height.',
          [
            `The denominator excludes x = ${a}. Elsewhere the graph follows y = ${c}x + ${b}.`,
            `The missing point is ${pair(a, c * a + b)}.`,
          ],
          pointAnswer
        );
      },
    ],
    [
      'log-models',
      'Exponential models',
      (easy) => {
        const n = int(1, easy ? 3 : 5),
          p = int(3, 9) * 10,
          t = int(2, 8);
        return task(
          `A sample begins at ${p * 2 ** n} grams and halves every ${t} days. How many days until ${p} grams remain?`,
          '',
          n * t,
          'Compare the remaining fraction with powers of one half.',
          [
            `The remaining fraction is 1/${2 ** n} = (1/2) raised to ${n}.`,
            `${n} half-lives take ${n * t} days.`,
          ],
          { unit: 'day' }
        );
      },
    ],
    [
      'periodic-functions',
      'Sinusoidal periods',
      (easy) => {
        const a = int(2, 8),
          b = int(2, easy ? 4 : 8),
          c = int(1, 5);
        return task(
          'Find the fundamental period in radians. Give an exact multiple of π.',
          `f(x) = ${a} sin(${b}x) + ${c}`,
          piMultiple(2, b),
          'A complete turn of the sine argument is 2π.',
          [
            `Over a period T the argument increases by ${b}T.`,
            `Solving ${b}T = 2π gives T = ${piMultiple(2, b)}.`,
          ],
          { answerType: 'pi', unit: 'radian' }
        );
      },
    ],
    [
      'unit-circle',
      'Unit-circle values',
      (easy) => {
        const angles = easy
          ? [
              [30, '1/2'],
              [90, '1'],
              [150, '1/2'],
              [270, '-1'],
            ]
          : [
              [210, '-1/2'],
              [330, '-1/2'],
              [450, '1'],
              [390, '1/2'],
              [-210, '1/2'],
              [-150, '-1/2'],
            ];
        const [angle, sine] = pick(angles),
          r = int(2, 8),
          coordinate = (Number(sine.split('/')[0]) * r) / (Number(sine.split('/')[1]) || 1);
        return task(
          'Find the y-coordinate of the point in Cartesian coordinates.',
          `Polar point (r, θ) = (${r}, ${angle}°)`,
          coordinate,
          'Use the sine of the polar angle to recover the vertical coordinate.',
          [
            `For this angle sin θ = ${sine}.`,
            `The vertical coordinate is r sin θ = ${r} × (${sine}) = ${coordinate}.`,
          ]
        );
      },
    ],
    [
      'trig-equations',
      'Trigonometric equations',
      (easy) => {
        const a = int(2, 8),
          negative = !easy && pick([true, false]),
          answers = negative ? '{210, 330}' : '{30, 150}';
        return task(
          'Give both solutions in degrees between 0° and 360° as a set of numbers.',
          `${2 * a} sin θ = ${negative ? '−' : ''}${a}`,
          answers,
          'Isolate sine and use the reference angle and the signs in each quadrant.',
          [
            `The sine value is ${negative ? '−' : ''}1/2 and the reference angle is 30°.`,
            `The solutions in the specified interval are ${answers}.`,
          ],
          { answerType: 'set', unit: 'degree' }
        );
      },
    ],
  ];
  return [algebraI, geometry, algebraII, precalculus];
}
