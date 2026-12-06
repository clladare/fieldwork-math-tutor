export function calculusCourses({ int, pick, fraction, piMultiple, task }) {
  function factorial(n) {
    let product = 1;
    for (let k = 2; k <= n; k++) product *= k;
    return product;
  }
  const sup = (n) => String(n).replace(/\d/g, (digit) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(digit)]);
  const ab = [
    [
      'limits',
      'Limits and continuity',
      (easy) => {
        const a = int(1, easy ? 4 : 8),
          b = easy ? a : int(1, 7);
        return task(
          `Find the limit as x approaches ${a}.`,
          `[(x − ${a})(x + ${b})] / (x − ${a})`,
          a + b,
          'Consider the values close to the input even though the displayed quotient is undefined there.',
          [
            `For x ≠ ${a}, the quotient simplifies to x + ${b}.`,
            `Those values approach ${a} + ${b} = ${a + b}.`,
          ]
        );
      },
    ],
    [
      'chain-rule',
      'The chain rule',
      (easy) => {
        const a = int(2, easy ? 3 : 5),
          b = int(1, 4),
          n = easy ? 2 : int(2, 4),
          x = int(0, 2),
          inner = a * x + b;
        return task(
          `Find the tangent slope at x = ${x}.`,
          `y = (${a}x + ${b})${sup(n)}`,
          a * n * inner ** (n - 1),
          'Differentiate the outside power and multiply by the derivative of the inside.',
          [
            `The derivative is ${a * n}(${a}x + ${b})${sup(n - 1)}.`,
            `At x = ${x}, it equals ${a * n} × ${inner ** (n - 1)} = ${a * n * inner ** (n - 1)}.`,
          ]
        );
      },
    ],
    [
      'fundamental-theorem',
      'Derivatives of accumulation functions',
      (easy) => {
        const a = int(1, 5),
          b = int(1, 4),
          x = int(1, easy ? 2 : 4),
          degree = easy ? 1 : 2;
        const u = x ** degree,
          du = degree * x ** (degree - 1),
          result = (a * u + b) * du;
        return task(
          `F(x) is the integral of ${a}t + ${b} from 0 to ${degree === 1 ? 'x' : 'x²'}. Find F′(${x}).`,
          '',
          result,
          'Apply the Fundamental Theorem of Calculus, including the derivative of the upper endpoint.',
          [
            `The integrand at the upper endpoint is ${a * u + b} when x = ${x}.`,
            `The endpoint derivative there is ${du}, so F′(${x}) = ${result}.`,
          ]
        );
      },
    ],
    [
      'implicit',
      'Implicit differentiation',
      (easy) => {
        const x = int(1, easy ? 4 : 8),
          y = int(2, easy ? 5 : 9),
          a = easy ? 1 : int(2, 5);
        return task(
          `Find dy/dx at (${x}, ${y}).`,
          `${a === 1 ? '' : a}x² + y² = ${a * x * x + y * y}`,
          fraction(-a * x, y),
          'Differentiate both sides with respect to x. The derivative of y² includes dy/dx.',
          [
            `Differentiating gives ${2 * a}x + 2y(dy/dx) = 0.`,
            `At the specified point, dy/dx = −${a * x}/${y} = ${fraction(-a * x, y)}.`,
          ]
        );
      },
    ],
    [
      'optimization',
      'Optimization',
      (easy) => {
        const side = int(3, easy ? 7 : 15),
          perimeter = 4 * side;
        return task(
          `A rectangular garden has perimeter ${perimeter} meters. What is its greatest possible area in square meters?`,
          '',
          side ** 2,
          'Use the perimeter constraint to express area as a function of one side.',
          [
            `If one side is x, the other is ${2 * side} − x. The area derivative is ${2 * side} − 2x.`,
            `The derivative changes from positive to negative at x = ${side}. The maximum area is ${side ** 2} square meters.`,
          ],
          { unit: 'm²' }
        );
      },
    ],
    [
      'substitution',
      'Integration by substitution',
      (easy) => {
        const k = int(1, easy ? 3 : 5),
          h = int(1, easy ? 2 : 4),
          p = easy ? 1 : int(2, 3),
          u = h * h + k;
        return task(
          `Evaluate the definite integral from 0 to ${h}.`,
          `∫ 2x(x² + ${k})${p === 1 ? '' : sup(p)} dx`,
          fraction(u ** (p + 1) - k ** (p + 1), p + 1),
          'Choose u to replace the inner expression and change the bounds.',
          [
            `Let u = x² + ${k}. Then du = 2x dx and the new limits are ${k} and ${u}.`,
            `Integrating u${sup(p)} gives [u${sup(p + 1)}/${p + 1}] between the bounds, or ${fraction(u ** (p + 1) - k ** (p + 1), p + 1)}.`,
          ]
        );
      },
    ],
    [
      'initial-value',
      'Differential equations',
      (easy) => {
        const k = int(2, 6),
          p = easy ? 1 : int(1, 3),
          c = int(1, 7),
          x = int(1, easy ? 2 : 4);
        return task(
          `A solution satisfies y(0) = ${c}. Find y(${x}).`,
          `dy/dx = ${k * (p + 1)}x${p === 1 ? '' : sup(p)}`,
          k * x ** (p + 1) + c,
          'Integrate the rate function, then use the initial condition to determine the constant.',
          [
            `Integration gives y = ${k}x${sup(p + 1)} + C. The initial condition gives C = ${c}.`,
            `Substituting ${x} gives ${k * x ** (p + 1) + c}.`,
          ]
        );
      },
    ],
    [
      'area-curves',
      'Area between curves',
      (easy) => {
        const a = int(2, easy ? 4 : 8);
        return task(
          'Find the area of the bounded region between these curves.',
          `y = ${a}x,  y = x²`,
          fraction(a ** 3, 6),
          'Find the intersection points, then integrate the upper curve minus the lower one.',
          [
            `The curves meet at x = 0 and x = ${a}. On that interval ${a}x is the upper curve.`,
            `Integrate ${a}x − x² from 0 to ${a} to obtain ${a}³/2 − ${a}³/3 = ${fraction(a ** 3, 6)}.`,
          ]
        );
      },
    ],
  ];
  const bc = [
    [
      'parts-integral',
      'Integration by parts',
      (easy) => {
        const a = int(2, 8),
          n = easy ? 1 : int(2, 5),
          result = piMultiple(n % 2 === 0 ? -a : a, n);
        return task(
          'Evaluate the integral from 0 to π. Give an exact multiple of π.',
          `∫ ${a}x sin(${n === 1 ? '' : n}x) dx`,
          result,
          'Choose u = x when integrating by parts. Account for the sign of cosine at the upper bound.',
          [
            `An antiderivative is −(${a}/${n})x cos(${n}x) + (${a}/${n ** 2})sin(${n}x).`,
            `The sine terms vanish at both endpoints. Since cos(${n}π) = ${n % 2 === 0 ? 1 : -1}, the definite integral is ${result}.`,
          ],
          { answerType: 'pi' }
        );
      },
    ],
    [
      'parametric',
      'Parametric differentiation',
      (easy) => {
        const a = int(2, 6),
          p = easy ? 2 : 3,
          t = int(1, easy ? 3 : 5),
          shift = int(1, 7);
        return task(
          `A curve is parameterized as shown. Find dy/dx at t = ${t}.`,
          `x = t² + ${shift},  y = ${a}t${sup(p)}`,
          fraction(a * p * t ** (p - 1), 2 * t),
          'For a nonzero horizontal rate, divide dy/dt by dx/dt.',
          [
            `At t = ${t}, the rates are dy/dt = ${a * p * t ** (p - 1)} and dx/dt = ${2 * t}.`,
            `The tangent slope is their ratio, ${fraction(a * p * t ** (p - 1), 2 * t)}.`,
          ]
        );
      },
    ],
    [
      'series-convergence',
      'Classifying infinite series',
      (easy) => {
        const family = pick(
            easy ? ['absolute', 'conditional'] : ['absolute', 'conditional', 'divergent']
          ),
          c = int(2, 9);
        const p = family === 'absolute' ? int(2, 5) : 1,
          alternating = family === 'conditional' || (family === 'absolute' && pick([true, false]));
        const target =
          family === 'absolute'
            ? 'absolutely convergent'
            : family === 'conditional'
              ? 'conditionally convergent'
              : 'divergent';
        const generalTerm = `${alternating ? '(−1)ⁿ ' : ''}${c}/n${p === 1 ? '' : sup(p)}`;
        const why =
          family === 'absolute'
            ? `The absolute series is ${c} times a p-series with p = ${p} > 1.`
            : family === 'conditional'
              ? `The positive magnitudes ${c}/n decrease to zero, so the alternating series converges.`
              : `This is ${c} times the harmonic series. Its partial sums grow without bound.`;
        const conclusion =
          family === 'conditional'
            ? 'The absolute series is a multiple of the divergent harmonic series. The original series converges conditionally.'
            : `Therefore the series is ${target}.`;
        return task(
          'Classify the infinite series as absolutely convergent, conditionally convergent, or divergent.',
          `Sum from n = 1 to ∞ of ${generalTerm}`,
          target,
          'Check absolute convergence first. If it fails, look at the signs and magnitudes of the original terms.',
          [why, conclusion],
          { answerType: 'classification' }
        );
      },
    ],
    [
      'polar-area',
      'Area in polar coordinates',
      (easy) => {
        const k = int(2, 9),
          half = !easy && pick([true, false]);
        const result = piMultiple(k * k, half ? 8 : 4);
        return task(
          `Find the polar area swept out from θ = 0 to θ = ${half ? 'π/2' : 'π'}. Give an exact multiple of π.`,
          `r = ${k} sin θ`,
          result,
          'Use one half the integral of the squared radius over the stated interval.',
          [
            `The integrand is (${k * k}/2)sin² θ. Replace sin² θ with (1 − cos 2θ)/2.`,
            `The sine endpoint term vanishes, giving area (${k * k}/4) × ${half ? '(π/2)' : 'π'} = ${result}.`,
          ],
          { answerType: 'pi' }
        );
      },
    ],
    [
      'taylor',
      'Taylor series coefficients',
      (easy) => {
        const k = int(2, easy ? 3 : 6),
          n = int(2, easy ? 3 : 6);
        return task(
          `Find the coefficient of x${sup(n)} in the Maclaurin series of f.`,
          `f(x) = e^(${k}x)`,
          fraction(k ** n, factorial(n)),
          'Use the nth derivative at zero divided by n factorial.',
          [
            `Each derivative introduces a factor of ${k}, so f⁽${sup(n)}⁾(0) = ${k ** n}.`,
            `The coefficient is ${k ** n}/${n}! = ${fraction(k ** n, factorial(n))}.`,
          ]
        );
      },
    ],
    [
      'series-radius',
      'Radius of convergence',
      (easy) => {
        const k = int(2, easy ? 5 : 8),
          a = int(1, 6),
          p = easy ? 1 : int(2, 4);
        return task(
          'Find the radius of convergence about the indicated center.',
          `Sum from n = 1 to ∞ of [${k}(x − ${a})]ⁿ / n${p === 1 ? '' : sup(p)}`,
          fraction(1, k),
          'Apply the ratio test at a general x. Endpoint tests do not change the radius.',
          [
            `The absolute ratio approaches ${k}|x − ${a}| because (n/(n + 1))${sup(p)} approaches 1.`,
            `Convergence is guaranteed for |x − ${a}| < 1/${k}, so the radius is 1/${k}.`,
          ]
        );
      },
    ],
    [
      'improper',
      'Improper integrals',
      (easy) => {
        const a = int(2, 8),
          b = easy ? 1 : int(2, 4),
          p = int(2, easy ? 3 : 5);
        return task(
          `Evaluate the improper integral from ${b} to ∞.`,
          `∫ ${a}/x${sup(p)} dx`,
          fraction(a, (p - 1) * b ** (p - 1)),
          'First integrate over a finite interval, then take the limit of the upper endpoint.',
          [
            `An antiderivative is −${a}/(${p - 1}x${sup(p - 1)}).`,
            `Its limit at infinity is zero. Subtract its value at ${b} to obtain ${fraction(a, (p - 1) * b ** (p - 1))}.`,
          ]
        );
      },
    ],
    [
      'alternating-error',
      'Alternating series error bounds',
      (easy) => {
        const k = int(2, 9),
          m = int(3, easy ? 6 : 10),
          p = easy ? 1 : int(2, 3);
        return task(
          `Use the alternating series error bound after summing terms n = 1 through ${m}. Give the magnitude of the first omitted term.`,
          `Sum from n = 1 to ∞ of (−1)ⁿ ${k}/n${p === 1 ? '' : sup(p)}`,
          fraction(k, (m + 1) ** p),
          'For decreasing term magnitudes tending to zero, the first omitted magnitude bounds the error.',
          [
            `The first omitted index is ${m + 1}. The term magnitudes ${k}/n${sup(p)} decrease to zero.`,
            `The bound is ${k}/${m + 1}${sup(p)} = ${fraction(k, (m + 1) ** p)}.`,
          ]
        );
      },
    ],
    [
      'geometric-series',
      'Infinite geometric sums',
      (easy) => {
        const a = int(2, 8),
          d = int(2, easy ? 4 : 7),
          r = !easy && pick([true, false]) ? -1 : 1;
        return task(
          'Find the exact sum of the infinite geometric series.',
          `Sum from n = 0 to ∞ of ${a}(${r}/${d})ⁿ`,
          fraction(a * d, d - r),
          'Identify the first term and common ratio, then check the magnitude of the ratio.',
          [
            `The first term is ${a}. The common ratio ${r}/${d} has magnitude below 1.`,
            `The sum is ${a}/(1 − (${r}/${d})) = ${fraction(a * d, d - r)}.`,
          ]
        );
      },
    ],
  ];
  return [ab, bc];
}
