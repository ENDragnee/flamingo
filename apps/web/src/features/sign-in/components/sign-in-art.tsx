/**
 * The sign-in illustration from the v3 prototype: role tickets on a rail, room
 * keys on a board and bottles on a shelf, in the role colours. Decorative.
 */

const TICKETS = [
  { x: 24, colour: "var(--role-waiter)", tilt: -3, label: "Waiter" },
  { x: 122, colour: "var(--role-bar)", tilt: 2, label: "Bar" },
  { x: 220, colour: "var(--role-front-desk)", tilt: -2, label: "Front desk" },
  { x: 318, colour: "var(--role-housekeeping)", tilt: 3, label: "Rooms" },
] as const;

/** Line widths on each ticket; the last one is a coloured total. */
const TICKET_LINES = [
  { y: 74, width: 62 },
  { y: 90, width: 50 },
  { y: 106, width: 62 },
  { y: 132, width: 36 },
] as const;

const BOTTLES = [
  { x: 22, colour: "var(--role-cashier)", height: 58 },
  { x: 52, colour: "var(--role-bar)", height: 70 },
  { x: 82, colour: "var(--role-waiter)", height: 52 },
  { x: 112, colour: "var(--role-kitchen)", height: 64 },
] as const;

const KEYS = [
  { x: 250, room: "101", colour: "var(--ready)" },
  { x: 290, room: "102", colour: "var(--destructive)" },
  { x: 330, room: "201", colour: "var(--waiting)" },
  { x: 370, room: "202", colour: "var(--ready)" },
] as const;

const RAIL = "var(--art-rail)";

export function SignInArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 420 290" aria-hidden="true" className={className}>
      <rect x="10" y="22" width="400" height="12" rx="2" fill={RAIL} />
      {TICKETS.map(({ x, colour, tilt, label }) => (
        <g key={label} transform={`rotate(${tilt} ${x + 42} 34)`}>
          <rect
            x={x}
            y="34"
            width="84"
            height="124"
            rx="3"
            fill="var(--art-paper)"
            stroke="var(--art-edge)"
          />
          <rect x={x} y="34" width="84" height="26" rx="3" fill={colour} />
          <rect x={x} y="54" width="84" height="6" fill={colour} />
          <text
            x={x + 42}
            y="52"
            fill="var(--on-tone)"
            fontSize="12.5"
            fontWeight="700"
            textAnchor="middle"
            fontFamily="var(--font-sans)"
          >
            {label}
          </text>
          {TICKET_LINES.map(({ y, width }, index) => {
            const total = index === TICKET_LINES.length - 1;
            return (
              <rect
                key={y}
                x={x + 10}
                y={y}
                width={width}
                height="7"
                rx="2"
                fill={total ? colour : "var(--border)"}
                opacity={total ? 0.4 : 1}
              />
            );
          })}
          <rect x={x + 31} y="28" width="22" height="12" rx="2" fill="var(--art-metal)" />
        </g>
      ))}
      <rect x="238" y="172" width="172" height="6" rx="1" fill={RAIL} />
      {KEYS.map(({ x, room, colour }) => (
        <g key={room}>
          <line x1={x + 14} y1="178" x2={x + 14} y2="192" stroke={RAIL} strokeWidth="2" />
          <rect
            x={x}
            y="192"
            width="28"
            height="44"
            rx="3"
            fill="var(--art-paper)"
            stroke={colour}
            strokeWidth="2.5"
          />
          <rect x={x} y="192" width="28" height="9" fill={colour} />
          <text
            x={x + 14}
            y="222"
            fontSize="10"
            fontWeight="700"
            textAnchor="middle"
            fill="var(--foreground)"
            fontFamily="var(--font-sans)"
          >
            {room}
          </text>
        </g>
      ))}
      <rect x="10" y="240" width="200" height="7" rx="1" fill="var(--art-shelf)" />
      {BOTTLES.map(({ x, colour, height }) => (
        <g key={x}>
          <rect x={x + 7} y={240 - height - 14} width="8" height="16" rx="1" fill={colour} />
          <rect x={x} y={240 - height} width="22" height={height} rx="3" fill={colour} />
          <rect
            x={x + 4}
            y={240 - height + 14}
            width="14"
            height={height * 0.35}
            rx="1"
            fill="var(--art-paper)"
            opacity="0.75"
          />
        </g>
      ))}
      <rect x="0" y="252" width="420" height="38" rx="2" fill={RAIL} />
      <rect x="0" y="252" width="420" height="5" fill="var(--art-rail-edge)" />
    </svg>
  );
}
