import { StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';

export default function Grain() {
  const { theme, settings } = useTheme();
  if (!settings.grain || theme.grain <= 0) return null;
  const file = theme.dark ? 'grain-dark.png' : 'grain-light.png';
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, {
        backgroundImage: `url(/${file})`,
        backgroundRepeat: 'repeat',
        opacity: theme.grain,
        pointerEvents: 'none',
      }]}
    />
  );
}
