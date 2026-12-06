import type {
  FormationShape,
  FortificationType,
  RegimentTemperament,
  UnitType,
  WeatherType,
} from '../game/types';

export function HeraldicCrest({ className = 'w-14 h-14' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      {/* Crossed medieval swords behind shield */}
      <path
        d="M11 53L51 13M53 53L13 13"
        stroke="#c9a055"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <path
        d="M14 45L19 50M50 45L45 50"
        stroke="#8d682d"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      {/* Kite heater shield silhouette */}
      <path
        d="M32 7L50 14V30C50 42.5 42.2 51.4 32 57C21.8 51.4 14 42.5 14 30V14L32 7Z"
        fill="#1c2738"
        stroke="#d8b062"
        strokeWidth="2.6"
      />
      {/* Interior quartering & crown motif */}
      <path
        d="M32 10.5V53M17 29H47"
        stroke="#d8b062"
        strokeOpacity="0.4"
        strokeWidth="1.4"
      />
      <path
        d="M23 26L26 19L32 23.5L38 19L41 26H23Z"
        fill="#d8b062"
      />
      <path
        d="M27 36L32 32L37 36L32 45L27 36Z"
        fill="#b83b32"
        stroke="#f1d392"
        strokeWidth="1.2"
      />
    </svg>
  );
}

export function UnitClassIcon({
  type,
  className = 'w-5 h-5',
}: {
  type: UnitType;
  className?: string;
}) {
  switch (type) {
    case 'spearman':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M4 20L19 5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M15 4L20 4L20 9L15 4Z" fill="currentColor" />
          <path d="M6 12C6 16 9 19 12 20C14 19 15 17 15 14V11L10.5 9.5L6 11V12Z" fill="currentColor" fillOpacity="0.28" stroke="currentColor" strokeWidth="1.6" />
        </svg>
      );
    case 'housecarl':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M12 3L19 6V12.5C19 16.8 15.9 19.9 12 21.5C8.1 19.9 5 16.8 5 12.5V6L12 3Z" fill="currentColor" fillOpacity="0.25" stroke="currentColor" strokeWidth="2" />
          <path d="M12 6.5V17.5M8.5 11H15.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 'swordsman':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M5 19L19 5M14 5H19V10" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M7 13L11 17M4 20L7.5 16.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
    case 'infantry':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <circle cx="12" cy="7.5" r="3" stroke="currentColor" strokeWidth="1.9" />
          <path d="M6.5 20V15C6.5 13.1 8.1 12 10 12H14C15.9 12 17.5 13.1 17.5 15V20" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
          <path d="M18 11L21 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 'archer':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M7 4C13 6.5 15.5 10.5 15.5 12C15.5 13.5 13 17.5 7 20" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
          <path d="M7 4V20" stroke="currentColor" strokeWidth="1.3" strokeOpacity="0.65" />
          <path d="M5 12H20M17 9.5L20 12L17 14.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'skirmisher':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M4 17L19 6M14.5 5.5L19.5 5.5L17.5 10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M7 20L17 12.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeOpacity="0.7" />
        </svg>
      );
    case 'cavalry':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M5 19L7.5 11.5L11 7.5L14.5 5L17 7.5L19.5 9.5L17.5 12L14 11.5L13.5 15L16 19H5Z" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" />
          <circle cx="15" cy="8.5" r="1" fill="currentColor" />
        </svg>
      );
    case 'commander':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M4 17L6 8L12 12L18 8L20 17H4Z" fill="currentColor" fillOpacity="0.3" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" />
          <path d="M5 20H19" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
          <circle cx="12" cy="6" r="1.4" fill="currentColor" />
        </svg>
      );
  }
}

export function TemperamentIcon({
  temperament,
  className = 'w-3 h-3',
}: {
  temperament: RegimentTemperament;
  className?: string;
}) {
  if (temperament === 'hotheaded') {
    return (
      <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
        <path
          d="M8.5 1.8C9.8 4 12.2 5.4 12.2 8.7C12.2 11.5 10.3 13.8 8 13.8C5.7 13.8 3.8 11.7 3.8 9C3.8 7 5 5.4 6.2 4.3C6 5.9 6.8 6.8 7.5 7.2C7.4 5.3 7.7 3.3 8.5 1.8Z"
          fill="currentColor"
        />
      </svg>
    );
  }
  if (temperament === 'cautious') {
    return (
      <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
        <path
          d="M1.8 8C3.2 5.2 5.4 3.8 8 3.8C10.6 3.8 12.8 5.2 14.2 8C12.8 10.8 10.6 12.2 8 12.2C5.4 12.2 3.2 10.8 1.8 8Z"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <circle cx="8" cy="8" r="2" fill="currentColor" />
      </svg>
    );
  }
  // stoic: steady shield anchor
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <path
        d="M8 2L13 4V8.2C13 11 10.8 13.1 8 14.2C5.2 13.1 3 11 3 8.2V4L8 2Z"
        fill="currentColor"
        fillOpacity="0.28"
        stroke="currentColor"
        strokeWidth="1.5"
      />
    </svg>
  );
}

export function WeatherIcon({
  weather,
  className = 'w-3.5 h-3.5',
}: {
  weather: WeatherType;
  className?: string;
}) {
  if (weather === 'rain_fog') {
    return (
      <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
        <path
          d="M4 9.5H12.2C13.4 9.5 14.2 8.7 14.2 7.6C14.2 6.6 13.4 5.8 12.4 5.8C12 4.1 10.6 3 8.9 3C7.2 3 5.8 4.1 5.4 5.7C3.9 5.8 2.8 6.8 2.8 8.1C2.8 8.9 3.3 9.5 4 9.5Z"
          stroke="currentColor"
          strokeWidth="1.4"
        />
        <path d="M5.5 11.5L4.8 14M8.5 11.5L7.8 14M11.5 11.5L10.8 14" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }
  if (weather === 'windy') {
    return (
      <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
        <path d="M2 6H10.5C11.6 6 12.3 5.3 12.3 4.4C12.3 3.5 11.6 2.8 10.7 2.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M2 9H13C13.9 9 14.5 9.6 14.5 10.5C14.5 11.4 13.8 12 12.9 12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M2 12H8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <circle cx="8" cy="8" r="3" fill="currentColor" />
      <path d="M8 2V3.5M8 12.5V14M2 8H3.5M12.5 8H14M3.8 3.8L4.9 4.9M11.1 11.1L12.2 12.2M12.2 3.8L11.1 4.9M4.9 11.1L3.8 12.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

export function FortIcon({
  type,
  className = 'w-5 h-5',
}: {
  type: FortificationType;
  className?: string;
}) {
  if (type === 'stakes') {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <path d="M4 18L9 6M10 18L14 5M16 18L20 7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M3 16H21" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <rect x="3" y="7" width="18" height="3.5" rx="0.8" fill="currentColor" fillOpacity="0.3" stroke="currentColor" strokeWidth="1.7" />
      <rect x="3" y="12" width="18" height="3.5" rx="0.8" fill="currentColor" fillOpacity="0.3" stroke="currentColor" strokeWidth="1.7" />
      <path d="M6.5 6V19M17.5 6V19" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function FormationIcon({
  shape,
  className = 'w-4 h-4',
}: {
  shape: FormationShape;
  className?: string;
}) {
  if (shape === 'wedge') {
    return (
      <svg viewBox="0 0 20 20" fill="currentColor" className={className} aria-hidden="true">
        <circle cx="10" cy="4" r="1.7" />
        <circle cx="7" cy="9.5" r="1.7" />
        <circle cx="13" cy="9.5" r="1.7" />
        <circle cx="4" cy="15" r="1.7" />
        <circle cx="10" cy="15" r="1.7" />
        <circle cx="16" cy="15" r="1.7" />
      </svg>
    );
  }
  if (shape === 'shieldwall') {
    return (
      <svg viewBox="0 0 20 20" fill="currentColor" className={className} aria-hidden="true">
        <rect x="3" y="5" width="14" height="3.5" rx="1" />
        <rect x="3" y="10.5" width="14" height="3.5" rx="1" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" className={className} aria-hidden="true">
      <circle cx="4" cy="7" r="1.6" />
      <circle cx="8" cy="7" r="1.6" />
      <circle cx="12" cy="7" r="1.6" />
      <circle cx="16" cy="7" r="1.6" />
      <circle cx="4" cy="13" r="1.6" />
      <circle cx="8" cy="13" r="1.6" />
      <circle cx="12" cy="13" r="1.6" />
      <circle cx="16" cy="13" r="1.6" />
    </svg>
  );
}
