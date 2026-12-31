import { Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeContext';

export default function Sheet({ visible, onClose, title, children }) {
  const { theme, settings } = useTheme();
  const radius = settings.squareCorners ? 0 : 20;
  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable style={styles.backdrop} onPress={onClose} />
        <Animated.View
          entering={FadeInDown.duration(260)}
          style={[
            styles.sheet,
            { backgroundColor: theme.card, borderTopLeftRadius: radius, borderTopRightRadius: radius, borderColor: theme.line },
          ]}
        >
          <Animated.View entering={FadeIn.duration(180)} style={styles.head}>
            {title && <Text style={[styles.title, { color: theme.ink }]}>{title}</Text>}
            <TouchableOpacity onPress={onClose} hitSlop={10} style={styles.close}>
              <Text style={[styles.closeText, { color: theme.dim }]}>Done</Text>
            </TouchableOpacity>
          </Animated.View>
          <View style={styles.body}>{children}</View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.62)' },
  sheet: {
    maxHeight: '86%',
    borderTopWidth: 1,
    paddingBottom: 28,
    minHeight: 0,
    overflow: 'hidden',
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(128,128,128,0.15)',
  },
  title: { fontSize: 17, fontWeight: '800' },
  close: { paddingVertical: 4, paddingHorizontal: 6 },
  closeText: { fontSize: 14, fontWeight: '700' },
  body: { paddingHorizontal: 20, paddingTop: 14, flexShrink: 1, minHeight: 0, overflowY: 'auto' },
});
