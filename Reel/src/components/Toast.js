import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLibrary } from '../store/useLibrary';
import { useTheme } from '../theme/ThemeContext';
import { Icon } from './Icons';

export default function Toast() {
  const toast = useLibrary((s) => s.toast);
  const undo = useLibrary((s) => s.undo);
  const clearToast = useLibrary((s) => s.clearToast);
  const { theme, settings } = useTheme();
  const insets = useSafeAreaInsets();
  if (!toast) return null;

  return (
    <Animated.View
      entering={FadeInDown.duration(220)}
      exiting={FadeOutDown.duration(180)}
      pointerEvents="box-none"
      style={[styles.wrap, { bottom: insets.bottom + 96 }]}
    >
      <View style={[styles.box, { backgroundColor: theme.card2, borderRadius: settings.squareCorners ? 0 : 14, borderColor: theme.line }]}>
        <Text style={[styles.text, { color: theme.ink }]}>{toast.message}</Text>
        {toast.undo && (
          <TouchableOpacity
            onPress={() => {
              toast.undo();
              clearToast();
            }}
            hitSlop={8}
            style={styles.undo}
          >
            <Icon name="undo" size={16} color={theme.b} />
            <Text style={[styles.undoText, { color: theme.b }]}>Undo</Text>
          </TouchableOpacity>
        )}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 16, right: 16, zIndex: 100 },
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 14,
    elevation: 8,
  },
  text: { fontSize: 14, fontWeight: '600', flexShrink: 1 },
  undo: { flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 12 },
  undoText: { fontSize: 13, fontWeight: '800' },
});
