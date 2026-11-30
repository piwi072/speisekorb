import { normalizeKey } from '../utils/ingredients'

interface ItemIconProps {
  name: string
  fallback?: string
  size?: number
}

/**
 * Renders bespoke, crisp Bring!-style vector pack illustrations for everyday items
 * where generic emojis fall short (especially Frischkäse-Packung, Quark/Skyr, Feta,
 * Mozzarella, Crème fraîche, Joghurt, Butter, Tofu) and clean emojis for everything else.
 */
export function ItemIcon({ name, fallback = '🛒', size = 32 }: ItemIconProps) {
  const key = normalizeKey(name)

  // Echte Frischkäse-Packung (ovaler weiß-blauer Becher mit Deckel & Kräuter-Akzent)
  if (key.includes('frischkaese')) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        aria-hidden="true"
        style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0 }}
      >
        {/* Oval tub body */}
        <path
          d="M9 21H39L36.5 36.5C36.1 39 33.9 40.5 31.2 40.5H16.8C14.1 40.5 11.9 39 11.5 36.5L9 21Z"
          fill="#FFFFFF"
          stroke="#2E5A78"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        {/* Blue-teal label band */}
        <path d="M10.4 27.5H37.6L36.8 33.5H11.2L10.4 27.5Z" fill="#DCEFF8" />
        {/* Little herb leaf on front label */}
        <path
          d="M24 28.4C26.3 28.4 27.8 29.8 27.8 31.6C25.5 31.6 24 30.2 24 28.4Z"
          fill="#2B7A54"
        />
        <path
          d="M24 31.7C21.8 31.7 20.4 30.5 20.4 29C22.4 29 24 30.2 24 31.7Z"
          fill="#3E9B6B"
        />
        {/* Rim & oval lid */}
        <rect
          x="6.5"
          y="15.5"
          width="35"
          height="6"
          rx="3"
          fill="#4A90BC"
          stroke="#2E5A78"
          strokeWidth="2"
        />
        <ellipse
          cx="24"
          cy="14.5"
          rx="15"
          ry="4.2"
          fill="#EBF6FC"
          stroke="#2E5A78"
          strokeWidth="2"
        />
        {/* Subtle creamy swirl highlight on lid */}
        <path
          d="M17.5 14.5C20 13.4 28 13.4 30.5 14.5"
          stroke="#4A90BC"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>
    )
  }

  // Butterstück im gelb-weißen Einschlagpapier
  if (key === 'butter') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        aria-hidden="true"
        style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0 }}
      >
        <path
          d="M8 23L16 14H40L32 23H8Z"
          fill="#FFF3B8"
          stroke="#9E741B"
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        <path
          d="M8 23H32V36H8V23Z"
          fill="#F9D76B"
          stroke="#9E741B"
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        <path
          d="M32 23L40 14V27L32 36V23Z"
          fill="#E9BC42"
          stroke="#9E741B"
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        {/* Paper band */}
        <path d="M16.5 23H24.5V36H16.5V23Z" fill="#FFFFFF" fillOpacity="0.88" />
        <path d="M16.5 23L24.5 14H31.5L23.5 23H16.5Z" fill="#FFFFFF" fillOpacity="0.72" />
      </svg>
    )
  }

  // Milchkarton / Hafermilch (klassischer Giebel-Getränkekarton)
  if (key === 'milch' || key.includes('hafermilch')) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        aria-hidden="true"
        style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0 }}
      >
        <path
          d="M14 17L20 9H30L34 17H14Z"
          fill="#E6F2FA"
          stroke="#2B5B84"
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        <rect
          x="14"
          y="17"
          width="20"
          height="24"
          rx="2.5"
          fill="#FFFFFF"
          stroke="#2B5B84"
          strokeWidth="2.1"
        />
        <rect x="15" y="25" width="18" height="9" fill="#4A90BC" />
        <circle cx="29" cy="13.2" r="1.8" fill="#4A90BC" />
      </svg>
    )
  }

  // Quark / Skyr hoher Becher
  if (key.includes('quark') || key.includes('skyr')) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        aria-hidden="true"
        style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0 }}
      >
        <path
          d="M12 16H36L33.5 39C33.3 40.5 32 41.5 30.5 41.5H17.5C16 41.5 14.7 40.5 14.5 39L12 16Z"
          fill="#FFFFFF"
          stroke="#2F5685"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <path d="M13 24H35L34.2 33H13.8L13 24Z" fill="#3B74B8" />
        <path d="M19 28.5H29" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
        <rect
          x="10"
          y="11"
          width="28"
          height="5.5"
          rx="2.5"
          fill="#DCEAF8"
          stroke="#2F5685"
          strokeWidth="2.1"
        />
      </svg>
    )
  }

  // Crème fraîche / Schmand Becher
  if (key.includes('creme-fraiche') || key.includes('schmand')) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        aria-hidden="true"
        style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0 }}
      >
        <path
          d="M11 19H37L34.5 38.5C34.2 40 33 41 31.4 41H16.6C15 41 13.8 40 13.5 38.5L11 19Z"
          fill="#FFFDF7"
          stroke="#6A4D70"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <path d="M12.2 26.5H35.8L35 33.5H13L12.2 26.5Z" fill="#EADCF0" />
        <rect
          x="9"
          y="14"
          width="30"
          height="5.5"
          rx="2.6"
          fill="#9B75A5"
          stroke="#6A4D70"
          strokeWidth="2"
        />
      </svg>
    )
  }

  // Joghurt-Becher
  if (key.includes('joghurt')) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        aria-hidden="true"
        style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0 }}
      >
        <path
          d="M13 17H35L32.8 39C32.6 40.4 31.4 41.5 30 41.5H18C16.6 41.5 15.4 40.4 15.2 39L13 17Z"
          fill="#FFFFFF"
          stroke="#366E59"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <path d="M14 25H34L33.3 32.5H14.7L14 25Z" fill="#D5EFE3" />
        <circle cx="24" cy="28.8" r="2.6" fill="#2B7A54" />
        <rect
          x="10.5"
          y="12"
          width="27"
          height="5.2"
          rx="2.5"
          fill="#E9F7F0"
          stroke="#366E59"
          strokeWidth="2.1"
        />
      </svg>
    )
  }

  // Feta-Block in Packung
  if (key.includes('feta') || key.includes('hirtenkaese')) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        aria-hidden="true"
        style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0 }}
      >
        <rect
          x="8"
          y="13"
          width="32"
          height="24"
          rx="4"
          fill="#FFFFFF"
          stroke="#2E5F8A"
          strokeWidth="2.2"
        />
        <path d="M8 28H40V33C40 35.2 38.2 37 36 37H12C9.8 37 8 35.2 8 33V28Z" fill="#3C7CB3" />
        <circle cx="17" cy="20" r="1.5" fill="#C7D7E6" />
        <circle cx="26" cy="22" r="1.7" fill="#C7D7E6" />
        <circle cx="31" cy="18.5" r="1.3" fill="#C7D7E6" />
      </svg>
    )
  }

  // Mozzarella-Beutel
  if (key.includes('mozzarella')) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        aria-hidden="true"
        style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0 }}
      >
        <rect
          x="10"
          y="9"
          width="28"
          height="31"
          rx="7"
          fill="#E5F2FB"
          stroke="#2C6591"
          strokeWidth="2.2"
        />
        <circle cx="24" cy="26" r="8.5" fill="#FFFFFF" stroke="#99BDD8" strokeWidth="1.6" />
        <path d="M15 14H33" stroke="#2C6591" strokeWidth="2" strokeLinecap="round" />
      </svg>
    )
  }

  // Tofu-Würfel (kein Eiswürfel mehr!)
  if (key === 'tofu' || key.includes('raeuchertofu')) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        aria-hidden="true"
        style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0 }}
      >
        <path
          d="M11 20L24 12L37 20V33L24 40L11 33V20Z"
          fill="#F7F1E1"
          stroke="#8C7B5C"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <path d="M11 20L24 27L37 20" stroke="#8C7B5C" strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M24 27V40" stroke="#8C7B5C" strokeWidth="1.8" />
      </svg>
    )
  }

  // Sprühdeo / Deospray / Haarspray (schlanke Spraydose mit Sprühkopf & feinem Sprühnebel)
  if (
    key.includes('spruehdeo') ||
    key.includes('deospray') ||
    key.includes('deo-spray') ||
    key.includes('haarspray') ||
    key.includes('raumspray') ||
    key.endsWith('spray') ||
    (key.includes('deo') && fallback === '✨')
  ) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        aria-hidden="true"
        style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0 }}
      >
        {/* Spray mist droplets */}
        <circle cx="34" cy="11" r="1.6" fill="#5BA8D6" />
        <circle cx="38.5" cy="8.5" r="1.4" fill="#5BA8D6" />
        <circle cx="39" cy="13.5" r="1.4" fill="#5BA8D6" />
        {/* Nozzle head */}
        <rect
          x="19"
          y="8"
          width="8"
          height="5.5"
          rx="1.8"
          fill="#E8F4FA"
          stroke="#2A5470"
          strokeWidth="2"
        />
        <circle cx="25" cy="10.8" r="1" fill="#2A5470" />
        {/* Curved shoulder + tall aerosol body */}
        <path
          d="M15 19C15 15.7 17.7 13.5 21 13.5H25C28.3 13.5 31 15.7 31 19V38.5C31 40.2 29.6 41.5 28 41.5H18C16.4 41.5 15 40.2 15 38.5V19Z"
          fill="#FFFFFF"
          stroke="#2A5470"
          strokeWidth="2.2"
        />
        {/* Fresh turquoise accent band */}
        <rect x="16.1" y="23" width="13.8" height="10" fill="#3AA39E" />
        <path d="M19.5 28H26.5" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
      </svg>
    )
  }

  // Deo / Roll-On / Antitranspirant (handlicher Deo-Roller mit Kugelkopf)
  if (
    key === 'deo' ||
    key.startsWith('deo-') ||
    key.includes('deoroller') ||
    key.includes('deodorant') ||
    key.includes('roll-on') ||
    key.includes('antitranspirant')
  ) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        aria-hidden="true"
        style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0 }}
      >
        {/* Dome cap / roller top */}
        <path
          d="M16 17C16 11.8 19.6 8.5 24 8.5C28.4 8.5 32 11.8 32 17H16Z"
          fill="#DCEFF8"
          stroke="#2E5B7A"
          strokeWidth="2.1"
        />
        {/* Ergonomic bottle body */}
        <path
          d="M14.5 17H33.5L31.5 38C31.3 40 29.6 41.5 27.6 41.5H20.4C18.4 41.5 16.7 40 16.5 38L14.5 17Z"
          fill="#FFFFFF"
          stroke="#2E5B7A"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <rect x="17" y="24" width="14" height="9.5" rx="2.5" fill="#4A90BC" />
        <circle cx="24" cy="28.8" r="2.2" fill="#FFFFFF" />
      </svg>
    )
  }

  // Duschgel / Shampoo / Spülung / Bodylotion (Pflegeflasche mit Klappdeckel & Tropfen)
  if (
    key.includes('duschgel') ||
    key.includes('duschbad') ||
    key.includes('shampoo') ||
    key.includes('spuelung') ||
    key.includes('conditioner') ||
    key.includes('bodylotion')
  ) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        aria-hidden="true"
        style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0 }}
      >
        <rect
          x="19"
          y="7.5"
          width="10"
          height="5"
          rx="2"
          fill="#2E6F7E"
          stroke="#234F5B"
          strokeWidth="1.8"
        />
        <path
          d="M14 19C14 15 17.2 12.5 21 12.5H27C30.8 12.5 34 15 34 19L32.5 38.5C32.3 40.2 30.9 41.5 29.2 41.5H18.8C17.1 41.5 15.7 40.2 15.5 38.5L14 19Z"
          fill="#F4FAFC"
          stroke="#234F5B"
          strokeWidth="2.2"
        />
        {/* Water drop emblem */}
        <path
          d="M24 22C24 22 28.5 27 28.5 30C28.5 32.5 26.5 34.5 24 34.5C21.5 34.5 19.5 32.5 19.5 30C19.5 27 24 22 24 22Z"
          fill="#43A1B5"
        />
      </svg>
    )
  }

  // Neutrales Bring!-Stil Einkaufspaket für völlig neue eigene Artikel (statt falschem Salatblatt!)
  if (fallback === '📦') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        aria-hidden="true"
        style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0 }}
      >
        <path
          d="M18 16V13.5C18 10.2 20.7 7.5 24 7.5C27.3 7.5 30 10.2 30 13.5V16"
          stroke="#7A5B43"
          strokeWidth="2.3"
          strokeLinecap="round"
        />
        <path
          d="M11 16H37L39 38C39.2 39.8 37.8 41.5 36 41.5H12C10.2 41.5 8.8 39.8 9 38L11 16Z"
          fill="#F6E7D3"
          stroke="#7A5B43"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <path d="M10.4 23H37.6" stroke="#DFC6A6" strokeWidth="2" />
        <circle cx="19" cy="19.5" r="1.4" fill="#7A5B43" />
        <circle cx="29" cy="19.5" r="1.4" fill="#7A5B43" />
      </svg>
    )
  }

  return (
    <span
      style={{
        fontSize: `${Math.round(size * 0.84)}px`,
        lineHeight: 1.05,
        display: 'inline-block',
        verticalAlign: 'middle',
      }}
      aria-hidden="true"
    >
      {fallback}
    </span>
  )
}
