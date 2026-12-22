import { useTheme } from '../theme';

export default function IcuLogo({ compact = false, alt = 'ICU' }) {
  const theme = useTheme();
  const wordmark =
    theme === 'light' ? '/assets/icu-wordmark-light.svg' : '/assets/icu-wordmark.svg';
  return (
    <img
      src={compact ? '/assets/icu-favicon.svg' : wordmark}
      alt={alt}
      width={compact ? 30 : 62}
      height={compact ? 30 : 26}
      style={{ colorScheme: theme, objectFit: 'contain' }}
    />
  );
}
