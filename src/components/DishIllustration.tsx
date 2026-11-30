import { DISH_ART_PRESET_MAP, DISH_ART_PRESETS, type DishArtId } from '../utils/dishArt'

function renderArtworkSvg(artId: DishArtId) {
  switch (artId) {
    case 'pizza':
      return (
        <svg viewBox="0 0 120 120" className="dish-art-svg" aria-hidden="true">
          <circle cx="60" cy="63" r="44" fill="rgba(0,0,0,0.16)" />
          <circle cx="60" cy="59" r="43" fill="#E9A857" stroke="#BA772B" strokeWidth="3" />
          <circle cx="60" cy="59" r="35" fill="#CF3F2B" />
          {/* Melted mozzarella patches */}
          <circle cx="46" cy="46" r="9" fill="#FFF6DF" />
          <circle cx="73" cy="49" r="10" fill="#FFF6DF" />
          <circle cx="56" cy="72" r="11" fill="#FFF6DF" />
          <circle cx="75" cy="71" r="7.5" fill="#FFF6DF" />
          <circle cx="41" cy="65" r="7" fill="#FFF6DF" />
          {/* Tomato / Pepperoni slices */}
          <circle cx="58" cy="51" r="5.5" fill="#B6291A" />
          <circle cx="46" cy="59" r="5" fill="#B6291A" />
          <circle cx="70" cy="62" r="5.5" fill="#B6291A" />
          <circle cx="63" cy="78" r="4.8" fill="#B6291A" />
          {/* Fresh basil leaves */}
          <path d="M56 56 C56 49, 65 49, 65 56 C65 61, 56 61, 56 56 Z" fill="#2E854E" />
          <path d="M44 42 C44 37, 51 37, 51 42 C51 46, 44 46, 44 42 Z" fill="#3BA05F" />
          <path d="M69 73 C69 68, 76 68, 76 73 C76 77, 69 77, 69 73 Z" fill="#2E854E" />
          {/* Slice cut lines */}
          <line x1="60" y1="16" x2="60" y2="102" stroke="rgba(120,45,20,0.22)" strokeWidth="1.6" />
          <line x1="17" y1="59" x2="103" y2="59" stroke="rgba(120,45,20,0.22)" strokeWidth="1.6" />
        </svg>
      )

    case 'pasta':
      return (
        <svg viewBox="0 0 120 120" className="dish-art-svg" aria-hidden="true">
          <ellipse cx="60" cy="78" rx="45" ry="22" fill="rgba(0,0,0,0.18)" />
          <ellipse cx="60" cy="72" rx="45" ry="23" fill="#FAF5EC" stroke="#E2D7C5" strokeWidth="2.5" />
          <ellipse cx="60" cy="70" rx="35" ry="17" fill="#F4C35E" />
          {/* Pasta nest swirls */}
          <path
            d="M34 70 C40 56, 80 56, 86 70 M38 75 C48 63, 72 63, 82 75 M43 64 C53 52, 69 52, 77 64"
            fill="none"
            stroke="#DF9E30"
            strokeWidth="4.2"
            strokeLinecap="round"
          />
          {/* Rich tomato sauce & parmesan */}
          <ellipse cx="60" cy="64" rx="18" ry="9" fill="#C93B27" />
          <circle cx="53" cy="62" r="2" fill="#FFF7E2" />
          <circle cx="65" cy="65" r="2.2" fill="#FFF7E2" />
          <circle cx="60" cy="59" r="1.8" fill="#FFF7E2" />
          {/* Basil garnish */}
          <path d="M58 58 C55 49, 66 47, 67 56 C63 60, 59 60, 58 58 Z" fill="#2E854E" />
          <path d="M52 59 C46 54, 51 47, 58 53 Z" fill="#3EA362" />
        </svg>
      )

    case 'soup':
      return (
        <svg viewBox="0 0 120 120" className="dish-art-svg" aria-hidden="true">
          {/* Steam */}
          <path
            d="M46 34 C43 27, 49 23, 46 16 M60 31 C57 24, 63 20, 60 13 M74 34 C71 27, 77 23, 74 16"
            fill="none"
            stroke="rgba(255,255,255,0.68)"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          {/* Pot handles */}
          <rect x="12" y="57" width="14" height="8" rx="4" fill="#3D352E" />
          <rect x="94" y="57" width="14" height="8" rx="4" fill="#3D352E" />
          {/* Bowl/Pot body */}
          <path d="M22 54 H98 L91 86 C89 95, 77 100, 60 100 C43 100, 31 95, 29 86 Z" fill="#FAF3E8" />
          <ellipse cx="60" cy="54" rx="38" ry="13" fill="#FAF3E8" stroke="#E2D6C3" strokeWidth="2" />
          <ellipse cx="60" cy="54" rx="33" ry="10.5" fill="#E8832A" />
          {/* Cream swirl & herbs */}
          <path
            d="M45 54 C52 49, 68 59, 74 53"
            fill="none"
            stroke="#FFF8EC"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <circle cx="55" cy="53" r="2.6" fill="#2E854E" />
          <circle cx="64" cy="56" r="2.2" fill="#2E854E" />
        </svg>
      )

    case 'salad':
      return (
        <svg viewBox="0 0 120 120" className="dish-art-svg" aria-hidden="true">
          {/* Crisp salad leaves */}
          <circle cx="44" cy="52" r="15" fill="#49A868" />
          <circle cx="62" cy="46" r="16" fill="#2F854D" />
          <circle cx="77" cy="53" r="14" fill="#5BB978" />
          <circle cx="51" cy="60" r="13" fill="#3C965B" />
          <circle cx="70" cy="61" r="13" fill="#2F854D" />
          {/* Cherry tomatoes & feta cubes */}
          <circle cx="47" cy="54" r="5.5" fill="#DF4430" />
          <circle cx="73" cy="51" r="5.5" fill="#DF4430" />
          <rect x="57" y="48" width="8" height="8" rx="2" fill="#FFFDF7" transform="rotate(14 57 48)" />
          <rect x="64" y="57" width="7.5" height="7.5" rx="2" fill="#FFFDF7" transform="rotate(-10 64 57)" />
          {/* Wooden/ceramic salad bowl front */}
          <path d="M20 62 H100 C97 86, 82 97, 60 97 C38 97, 23 86, 20 62 Z" fill="#F5EDE0" />
          <path d="M20 62 H100" stroke="#DFD2BE" strokeWidth="3" strokeLinecap="round" />
        </svg>
      )

    case 'curry':
      return (
        <svg viewBox="0 0 120 120" className="dish-art-svg" aria-hidden="true">
          <circle cx="60" cy="63" r="42" fill="rgba(0,0,0,0.16)" />
          <circle cx="60" cy="60" r="41" fill="#FAF5EC" stroke="#E5DAC8" strokeWidth="2.5" />
          {/* Golden curry half */}
          <path d="M60 24 A36 36 0 0 1 60 96 Z" fill="#DF851D" />
          {/* Fluffy white rice half */}
          <path d="M60 24 A36 36 0 0 0 60 96 C54 76, 65 44, 60 24 Z" fill="#FFFDF9" />
          {/* Rice texture */}
          <circle cx="44" cy="49" r="2" fill="#E6DEC8" />
          <circle cx="39" cy="61" r="2" fill="#E6DEC8" />
          <circle cx="47" cy="72" r="2" fill="#E6DEC8" />
          <circle cx="48" cy="58" r="1.8" fill="#2D2926" />
          {/* Curry veggies */}
          <circle cx="74" cy="48" r="6" fill="#358C51" />
          <circle cx="80" cy="64" r="5.5" fill="#D9452F" />
          <circle cx="71" cy="73" r="5" fill="#F6CA56" />
        </svg>
      )

    case 'burger':
      return (
        <svg viewBox="0 0 120 120" className="dish-art-svg" aria-hidden="true">
          <ellipse cx="60" cy="95" rx="38" ry="8" fill="rgba(0,0,0,0.18)" />
          {/* Bottom bun */}
          <rect x="26" y="78" width="68" height="13" rx="6.5" fill="#DF9B4D" />
          {/* Grilled patty */}
          <rect x="23" y="66" width="74" height="13" rx="6.5" fill="#5E3524" />
          {/* Melted cheese triangle */}
          <polygon points="28,66 92,66 64,75" fill="#F8C53A" />
          {/* Tomato & wavy lettuce */}
          <rect x="28" y="60" width="64" height="6" rx="3" fill="#D63E2A" />
          <path
            d="M22 59 Q31 53, 40 59 T58 59 T76 59 T98 59"
            fill="none"
            stroke="#44A662"
            strokeWidth="6"
            strokeLinecap="round"
          />
          {/* Top brioche bun + sesame seeds */}
          <path d="M25 55 C25 31, 95 31, 95 55 Z" fill="#E7A556" />
          <ellipse cx="48" cy="41" rx="2.6" ry="1.4" fill="#FFF6DF" />
          <ellipse cx="61" cy="38" rx="2.6" ry="1.4" fill="#FFF6DF" />
          <ellipse cx="73" cy="42" rx="2.6" ry="1.4" fill="#FFF6DF" />
          <ellipse cx="55" cy="46" rx="2.6" ry="1.4" fill="#FFF6DF" />
        </svg>
      )

    case 'wraps':
      return (
        <svg viewBox="0 0 120 120" className="dish-art-svg" aria-hidden="true">
          <ellipse cx="60" cy="90" rx="38" ry="10" fill="rgba(0,0,0,0.16)" />
          {/* Back wrap */}
          <g transform="rotate(-18 55 58)">
            <rect x="36" y="28" width="34" height="62" rx="14" fill="#F1CF98" stroke="#CE9F5B" strokeWidth="2" />
            <ellipse cx="53" cy="32" rx="15" ry="8" fill="#439E5E" />
            <circle cx="48" cy="32" r="4.5" fill="#D8402C" />
            <circle cx="58" cy="33" r="4" fill="#F5C344" />
          </g>
          {/* Front wrap */}
          <g transform="rotate(14 68 62)">
            <rect x="50" y="32" width="34" height="60" rx="14" fill="#F7DDB0" stroke="#D5A866" strokeWidth="2" />
            <ellipse cx="67" cy="36" rx="15" ry="8" fill="#3B9355" />
            <circle cx="63" cy="35" r="4.5" fill="#E04834" />
            <circle cx="72" cy="37" r="4.2" fill="#FFF8EA" />
            {/* Grill marks */}
            <line x1="56" y1="54" x2="76" y2="50" stroke="#C8934D" strokeWidth="2.2" strokeLinecap="round" />
            <line x1="56" y1="66" x2="76" y2="62" stroke="#C8934D" strokeWidth="2.2" strokeLinecap="round" />
          </g>
        </svg>
      )

    case 'fish':
      return (
        <svg viewBox="0 0 120 120" className="dish-art-svg" aria-hidden="true">
          <ellipse cx="60" cy="64" rx="45" ry="31" fill="rgba(0,0,0,0.16)" />
          <ellipse cx="60" cy="60" rx="44" ry="30" fill="#FAF6EE" stroke="#DFD5C5" strokeWidth="2.5" />
          {/* Salmon fillet */}
          <rect
            x="31"
            y="46"
            width="52"
            height="24"
            rx="9"
            fill="#F07B62"
            transform="rotate(-8 57 58)"
          />
          <path
            d="M38 50 L46 68 M51 48 L59 66 M64 46 L72 64"
            stroke="#FAD0C3"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          {/* Lemon wheel */}
          <circle cx="80" cy="68" r="11" fill="#F7D54A" stroke="#E4B825" strokeWidth="2" />
          <circle cx="80" cy="68" r="7.5" fill="#FFF5B8" />
          {/* Dill/herb sprig */}
          <path
            d="M40 73 Q54 68, 66 74"
            fill="none"
            stroke="#2E854E"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
        </svg>
      )

    case 'oven':
      return (
        <svg viewBox="0 0 120 120" className="dish-art-svg" aria-hidden="true">
          {/* Baking dish handles */}
          <rect x="13" y="54" width="94" height="32" rx="8" fill="#FAF3E8" />
          <rect x="20" y="38" width="80" height="50" rx="12" fill="#FAF3E8" stroke="#E0D3C0" strokeWidth="2.5" />
          {/* Bubbling golden gratin top */}
          <rect x="26" y="44" width="68" height="38" rx="9" fill="#EBA43B" />
          <circle cx="42" cy="56" r="6" fill="#D47423" />
          <circle cx="64" cy="53" r="7" fill="#FFF2C6" />
          <circle cx="79" cy="66" r="6" fill="#D47423" />
          <circle cx="49" cy="70" r="6.5" fill="#FFF2C6" />
          {/* Rosemary / greens */}
          <circle cx="58" cy="63" r="4" fill="#2E854E" />
          <circle cx="72" cy="56" r="3.5" fill="#3B9B5E" />
          <circle cx="38" cy="66" r="3.5" fill="#2E854E" />
        </svg>
      )

    case 'skillet':
      return (
        <svg viewBox="0 0 120 120" className="dish-art-svg" aria-hidden="true">
          {/* Skillet handle */}
          <rect
            x="84"
            y="24"
            width="10"
            height="32"
            rx="5"
            fill="#2E2926"
            transform="rotate(42 89 40)"
          />
          {/* Cast iron pan */}
          <circle cx="55" cy="64" r="36" fill="#2E2926" stroke="#453E3A" strokeWidth="3" />
          <circle cx="55" cy="64" r="30" fill="#433A34" />
          {/* Seared golden bites & veggies */}
          <rect x="38" y="49" width="14" height="11" rx="4" fill="#DF9544" transform="rotate(-12 45 54)" />
          <rect x="56" y="47" width="15" height="11" rx="4" fill="#D48432" transform="rotate(15 63 52)" />
          <rect x="46" y="65" width="16" height="11" rx="4" fill="#E39E4F" transform="rotate(6 54 70)" />
          <circle cx="39" cy="69" r="5" fill="#D9452F" />
          <circle cx="70" cy="67" r="5.5" fill="#3E9E5E" />
          <circle cx="55" cy="59" r="4" fill="#F5CF58" />
        </svg>
      )

    case 'pancakes':
      return (
        <svg viewBox="0 0 120 120" className="dish-art-svg" aria-hidden="true">
          <ellipse cx="60" cy="86" rx="42" ry="13" fill="#FAF4EA" />
          {/* Stack of 3 golden pancakes */}
          <ellipse cx="60" cy="76" rx="31" ry="9.5" fill="#D68A35" />
          <ellipse cx="60" cy="68" rx="31" ry="9.5" fill="#E6A14A" />
          <ellipse cx="60" cy="60" rx="31" ry="9.5" fill="#D68A35" />
          <ellipse cx="60" cy="52" rx="30" ry="9.5" fill="#EEAF5C" />
          {/* Syrup drizzle */}
          <path
            d="M44 50 C52 45, 68 45, 75 51 C75 58, 71 64, 69 64 C67 64, 67 56, 62 56 C58 56, 57 67, 54 67 C51 67, 51 55, 44 50 Z"
            fill="#9E4A19"
          />
          {/* Butter pat & berries */}
          <rect x="54" y="45" width="11" height="8" rx="2" fill="#FFF3B2" transform="rotate(-8 59 49)" />
          <circle cx="46" cy="48" r="4" fill="#C93545" />
          <circle cx="72" cy="49" r="3.6" fill="#3B4D7A" />
        </svg>
      )

    case 'baking':
      return (
        <svg viewBox="0 0 120 120" className="dish-art-svg" aria-hidden="true">
          <circle cx="60" cy="64" r="41" fill="rgba(0,0,0,0.15)" />
          <circle cx="60" cy="60" r="40" fill="#FAF4EC" stroke="#E5D9C8" strokeWidth="2.5" />
          {/* Golden shortbread / Engelsaugen jam cookies */}
          <circle cx="48" cy="55" r="17" fill="#F0C27B" stroke="#D49D4E" strokeWidth="2" />
          <circle cx="48" cy="55" r="7.5" fill="#C4263B" />
          <circle cx="46" cy="53" r="2.2" fill="#F26D7D" />
          <circle cx="73" cy="66" r="16" fill="#F4CA87" stroke="#D49D4E" strokeWidth="2" />
          <circle cx="73" cy="66" r="7" fill="#C4263B" />
          <circle cx="71" cy="64" r="2" fill="#F26D7D" />
          {/* Powdered sugar sparkles */}
          <circle cx="38" cy="46" r="1.6" fill="#FFFFFF" />
          <circle cx="57" cy="45" r="1.5" fill="#FFFFFF" />
          <circle cx="82" cy="57" r="1.6" fill="#FFFFFF" />
          <circle cx="64" cy="75" r="1.5" fill="#FFFFFF" />
        </svg>
      )

    case 'breakfast':
      return (
        <svg viewBox="0 0 120 120" className="dish-art-svg" aria-hidden="true">
          <circle cx="60" cy="63" r="40" fill="rgba(0,0,0,0.15)" />
          <circle cx="60" cy="60" r="39" fill="#FAF6EE" stroke="#E3D9C7" strokeWidth="2.5" />
          <circle cx="60" cy="60" r="31" fill="#F7EFE2" />
          {/* Banana slices */}
          <circle cx="46" cy="50" r="7.5" fill="#FFF6C7" stroke="#E7D282" strokeWidth="1.8" />
          <circle cx="57" cy="46" r="7.5" fill="#FFF6C7" stroke="#E7D282" strokeWidth="1.8" />
          {/* Berries & granola */}
          <circle cx="72" cy="54" r="5.5" fill="#D13B49" />
          <circle cx="67" cy="66" r="5" fill="#D13B49" />
          <circle cx="76" cy="65" r="4" fill="#3D4E7A" />
          <circle cx="54" cy="60" r="3.8" fill="#3D4E7A" />
          <circle cx="45" cy="67" r="3.2" fill="#C98A3C" />
          <circle cx="53" cy="72" r="3.2" fill="#C98A3C" />
          <circle cx="60" cy="75" r="2.8" fill="#C98A3C" />
        </svg>
      )

    case 'plate':
    default:
      return (
        <svg viewBox="0 0 120 120" className="dish-art-svg" aria-hidden="true">
          <circle cx="60" cy="63" r="39" fill="rgba(0,0,0,0.15)" />
          <circle cx="60" cy="60" r="38" fill="#FAF6EE" stroke="#E2D8C7" strokeWidth="2.5" />
          <circle cx="60" cy="60" r="27" fill="none" stroke="#E5DCCB" strokeWidth="2" />
          {/* Herb sprig */}
          <path
            d="M47 68 Q60 52, 74 54"
            fill="none"
            stroke="#2E854E"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          <ellipse cx="56" cy="56" rx="6" ry="3.5" fill="#3B9B5E" transform="rotate(-30 56 56)" />
          <ellipse cx="67" cy="61" rx="6" ry="3.5" fill="#2E854E" transform="rotate(20 67 61)" />
        </svg>
      )
  }
}

export function DishIllustration({
  artId,
  compact = false,
  className,
}: {
  artId: DishArtId
  compact?: boolean
  className?: string
}) {
  const preset = DISH_ART_PRESET_MAP.get(artId) ?? DISH_ART_PRESETS[DISH_ART_PRESETS.length - 1]
  return (
    <div
      className={`dish-art-canvas ${compact ? 'compact' : ''} ${className ?? ''}`.trim()}
      style={{
        background: `linear-gradient(140deg, ${preset.bgStart} 0%, ${preset.bgEnd} 100%)`,
      }}
      aria-hidden="true"
    >
      {renderArtworkSvg(artId)}
    </div>
  )
}
