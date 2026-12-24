import { lazy, Suspense, type ComponentProps } from 'react';
import { useReducedMotion } from 'motion/react';

type BadgeProps = Pick<ComponentProps<typeof import('lottie-react').LottieLight>,
  'className' | 'src' | 'autoplay' | 'loop' | 'aria-hidden'>;

function Placeholder({ className }: BadgeProps) {
  return <span aria-hidden="true" className={className} />;
}

// A decorative animation should never suspend the receipt or block kitchen controls.
const Player = lazy<typeof Placeholder>(() => import('lottie-react')
  .then(({ LottieLight }) => ({ default: (props: BadgeProps) => <LottieLight {...props} /> }))
  .catch(() => ({ default: Placeholder })));

function LottieLight(props: BadgeProps) {
  return (
    <Suspense fallback={<Placeholder {...props} />}>
      <Player {...props} />
    </Suspense>
  );
}

/**
 * Valid Bodymovin/Lottie v5 JSON: expanding Cobalt circle + animated checkmark stroke.
 */
const SUCCESS_CHECK_DATA = {
  v: '5.7.4',
  fr: 60,
  ip: 0,
  op: 60,
  w: 100,
  h: 100,
  nm: 'SuccessCheck',
  ddd: 0,
  assets: [],
  layers: [
    {
      ddd: 0,
      ind: 1,
      ty: 4,
      nm: 'Ring',
      sr: 1,
      ks: {
        o: { a: 0, k: 100 },
        r: { a: 0, k: 0 },
        p: { a: 0, k: [50, 50, 0] },
        a: { a: 0, k: [0, 0, 0] },
        s: {
          a: 1,
          k: [
            { t: 0, s: [0, 0, 100], e: [108, 108, 100], i: { x: [0.22], y: [1] }, o: { x: [0.36], y: [0] } },
            { t: 22, s: [108, 108, 100], e: [100, 100, 100], i: { x: [0.22], y: [1] }, o: { x: [0.36], y: [0] } },
            { t: 32, s: [100, 100, 100] },
          ],
        },
      },
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [76, 76] }, nm: 'Ellipse' },
            { ty: 'fl', c: { a: 0, k: [0.933, 0.957, 1, 1] }, o: { a: 0, k: 100 }, nm: 'Fill' },
            { ty: 'st', c: { a: 0, k: [0.114, 0.388, 0.929, 1] }, o: { a: 0, k: 100 }, w: { a: 0, k: 4 }, nm: 'Stroke' },
            { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
          ],
          nm: 'CircleGroup',
        },
      ],
      ip: 0,
      op: 60,
      st: 0,
    },
    {
      ddd: 0,
      ind: 2,
      ty: 4,
      nm: 'Check',
      sr: 1,
      ks: {
        o: { a: 0, k: 100 },
        r: { a: 0, k: 0 },
        p: { a: 0, k: [50, 50, 0] },
        a: { a: 0, k: [0, 0, 0] },
        s: { a: 0, k: [100, 100, 100] },
      },
      shapes: [
        {
          ty: 'gr',
          it: [
            {
              ty: 'sh',
              ks: {
                a: 0,
                k: {
                  i: [[0, 0], [0, 0], [0, 0]],
                  o: [[0, 0], [0, 0], [0, 0]],
                  v: [[-16, 1], [-5, 12], [18, -12]],
                  c: false,
                },
              },
              nm: 'CheckPath',
            },
            {
              ty: 'tm',
              s: { a: 0, k: 0 },
              e: {
                a: 1,
                k: [
                  { t: 16, s: [0], e: [100], i: { x: [0.22], y: [1] }, o: { x: [0.36], y: [0] } },
                  { t: 40, s: [100] },
                ],
              },
              o: { a: 0, k: 0 },
              nm: 'Trim',
            },
            { ty: 'st', c: { a: 0, k: [0.114, 0.388, 0.929, 1] }, o: { a: 0, k: 100 }, w: { a: 0, k: 6 }, lc: 2, lj: 2, nm: 'Stroke' },
            { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
          ],
          nm: 'CheckGroup',
        },
      ],
      ip: 0,
      op: 60,
      st: 0,
    },
  ],
};

/**
 * Valid Bodymovin/Lottie v5 JSON: gentle pulsing kitchen steam & plate rings.
 */
const COOKING_PULSE_DATA = {
  v: '5.7.4',
  fr: 60,
  ip: 0,
  op: 90,
  w: 100,
  h: 100,
  nm: 'CookingPulse',
  ddd: 0,
  assets: [],
  layers: [
    {
      ddd: 0,
      ind: 1,
      ty: 4,
      nm: 'OuterPulse',
      sr: 1,
      ks: {
        o: {
          a: 1,
          k: [
            { t: 0, s: [45], e: [0], i: { x: [0.4], y: [1] }, o: { x: [0.2], y: [0] } },
            { t: 90, s: [0] },
          ],
        },
        r: { a: 0, k: 0 },
        p: { a: 0, k: [50, 56, 0] },
        a: { a: 0, k: [0, 0, 0] },
        s: {
          a: 1,
          k: [
            { t: 0, s: [75, 75, 100], e: [128, 128, 100], i: { x: [0.4], y: [1] }, o: { x: [0.2], y: [0] } },
            { t: 90, s: [128, 128, 100] },
          ],
        },
      },
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [56, 56] }, nm: 'Pulse' },
            { ty: 'st', c: { a: 0, k: [0.114, 0.388, 0.929, 1] }, o: { a: 0, k: 100 }, w: { a: 0, k: 3 }, nm: 'Stroke' },
            { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
          ],
          nm: 'PulseGroup',
        },
      ],
      ip: 0,
      op: 90,
      st: 0,
    },
    {
      ddd: 0,
      ind: 2,
      ty: 4,
      nm: 'ClocheDome',
      sr: 1,
      ks: {
        o: { a: 0, k: 100 },
        r: { a: 0, k: 0 },
        p: {
          a: 1,
          k: [
            { t: 0, s: [50, 56, 0], e: [50, 51, 0], i: { x: [0.5], y: [1] }, o: { x: [0.5], y: [0] } },
            { t: 45, s: [50, 51, 0], e: [50, 56, 0], i: { x: [0.5], y: [1] }, o: { x: [0.5], y: [0] } },
            { t: 90, s: [50, 56, 0] },
          ],
        },
        a: { a: 0, k: [0, 0, 0] },
        s: { a: 0, k: [100, 100, 100] },
      },
      shapes: [
        {
          ty: 'gr',
          it: [
            {
              ty: 'sh',
              ks: {
                a: 0,
                k: {
                  i: [[0, 0], [-14, 0], [0, -14], [0, 0]],
                  o: [[0, -14], [14, 0], [0, 0], [0, 0]],
                  v: [[-22, 8], [0, -14], [22, 8], [-22, 8]],
                  c: true,
                },
              },
              nm: 'Dome',
            },
            { ty: 'fl', c: { a: 0, k: [0.933, 0.957, 1, 1] }, o: { a: 0, k: 100 }, nm: 'Fill' },
            { ty: 'st', c: { a: 0, k: [0.114, 0.388, 0.929, 1] }, o: { a: 0, k: 100 }, w: { a: 0, k: 3.5 }, lc: 2, lj: 2, nm: 'Stroke' },
            { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
          ],
          nm: 'DomeGroup',
        },
      ],
      ip: 0,
      op: 90,
      st: 0,
    },
    {
      ddd: 0,
      ind: 3,
      ty: 4,
      nm: 'Steam1',
      sr: 1,
      ks: {
        o: {
          a: 1,
          k: [
            { t: 0, s: [0], e: [90], i: { x: [0.5], y: [1] }, o: { x: [0.5], y: [0] } },
            { t: 45, s: [90], e: [0], i: { x: [0.5], y: [1] }, o: { x: [0.5], y: [0] } },
            { t: 90, s: [0] },
          ],
        },
        r: { a: 0, k: 0 },
        p: {
          a: 1,
          k: [
            { t: 0, s: [50, 34, 0], e: [50, 22, 0], i: { x: [0.4], y: [1] }, o: { x: [0.4], y: [0] } },
            { t: 90, s: [50, 22, 0] },
          ],
        },
        a: { a: 0, k: [0, 0, 0] },
        s: { a: 0, k: [100, 100, 100] },
      },
      shapes: [
        {
          ty: 'gr',
          it: [
            {
              ty: 'sh',
              ks: {
                a: 0,
                k: {
                  i: [[0, 0], [4, 3], [0, 0]],
                  o: [[-4, -3], [0, 0], [0, 0]],
                  v: [[0, 6], [-2, 0], [2, -6]],
                  c: false,
                },
              },
              nm: 'SteamWave',
            },
            { ty: 'st', c: { a: 0, k: [0.114, 0.388, 0.929, 1] }, o: { a: 0, k: 100 }, w: { a: 0, k: 3 }, lc: 2, lj: 2, nm: 'Stroke' },
            { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
          ],
          nm: 'SteamGroup',
        },
      ],
      ip: 0,
      op: 90,
      st: 0,
    },
  ],
};

/**
 * Valid Bodymovin/Lottie v5 JSON: rotating orbital sparkle/compass badge for onboarding.
 */
const SPARKLE_ORBIT_DATA = {
  v: '5.7.4',
  fr: 60,
  ip: 0,
  op: 120,
  w: 100,
  h: 100,
  nm: 'SparkleOrbit',
  ddd: 0,
  assets: [],
  layers: [
    {
      ddd: 0,
      ind: 1,
      ty: 4,
      nm: 'Orbit',
      sr: 1,
      ks: {
        o: { a: 0, k: 100 },
        r: {
          a: 1,
          k: [
            { t: 0, s: [0], e: [360] },
            { t: 120, s: [360] },
          ],
        },
        p: { a: 0, k: [50, 50, 0] },
        a: { a: 0, k: [0, 0, 0] },
        s: { a: 0, k: [100, 100, 100] },
      },
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [74, 74] }, nm: 'OrbitRing' },
            { ty: 'st', c: { a: 0, k: [0.576, 0.773, 0.992, 1] }, o: { a: 0, k: 100 }, w: { a: 0, k: 3 }, d: [{ n: 'd', v: 8 }, { n: 'g', v: 8 }], nm: 'Dashed' },
            { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
          ],
          nm: 'OrbitGroup',
        },
      ],
      ip: 0,
      op: 120,
      st: 0,
    },
    {
      ddd: 0,
      ind: 2,
      ty: 4,
      nm: 'CoreStar',
      sr: 1,
      ks: {
        o: { a: 0, k: 100 },
        r: { a: 0, k: 0 },
        p: { a: 0, k: [50, 50, 0] },
        a: { a: 0, k: [0, 0, 0] },
        s: {
          a: 1,
          k: [
            { t: 0, s: [92, 92, 100], e: [108, 108, 100], i: { x: [0.5], y: [1] }, o: { x: [0.5], y: [0] } },
            { t: 60, s: [108, 108, 100], e: [92, 92, 100], i: { x: [0.5], y: [1] }, o: { x: [0.5], y: [0] } },
            { t: 120, s: [92, 92, 100] },
          ],
        },
      },
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'sr', sy: 1, pt: { a: 0, k: 4 }, p: { a: 0, k: [0, 0] }, r: { a: 0, k: 0 }, ir: { a: 0, k: 9 }, is: { a: 0, k: 0 }, or: { a: 0, k: 22 }, os: { a: 0, k: 0 }, nm: 'Star' },
            { ty: 'fl', c: { a: 0, k: [0.114, 0.388, 0.929, 1] }, o: { a: 0, k: 100 }, nm: 'Fill' },
            { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
          ],
          nm: 'StarGroup',
        },
      ],
      ip: 0,
      op: 120,
      st: 0,
    },
  ],
};

interface LottieBadgeProps {
  className?: string;
  loop?: boolean;
}

export function SuccessCheckLottie({ className = 'h-14 w-14', loop = false }: LottieBadgeProps) {
  const reduced = useReducedMotion();
  return (
    <LottieLight
      src={SUCCESS_CHECK_DATA}
      autoplay={!reduced}
      loop={loop}
      className={className}
      aria-hidden="true"
    />
  );
}

export function CookingPulseLottie({ className = 'h-16 w-16', loop = true }: LottieBadgeProps) {
  const reduced = useReducedMotion();
  return (
    <LottieLight
      src={COOKING_PULSE_DATA}
      autoplay={!reduced}
      loop={!reduced && loop}
      className={className}
      aria-hidden="true"
    />
  );
}

export function SparkleOrbitLottie({ className = 'h-12 w-12', loop = true }: LottieBadgeProps) {
  const reduced = useReducedMotion();
  return (
    <LottieLight
      src={SPARKLE_ORBIT_DATA}
      autoplay={!reduced}
      loop={!reduced && loop}
      className={className}
      aria-hidden="true"
    />
  );
}
