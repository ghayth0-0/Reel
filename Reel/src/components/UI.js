import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeContext';
import Cover from './Cover';
import { Icon } from './Icons';

export function Screen({ children, style, contentContainerStyle, noScroll }) {
  const insets = useSafeAreaInsets();
  const Wrapper = noScroll ? View : ScrollView;
  return (
    <Wrapper
      style={[styles.screen, { paddingTop: insets.top + 2 }, style]}
      contentContainerStyle={noScroll ? undefined : [{ paddingBottom: insets.bottom + 116 }, contentContainerStyle]}
    >
      {children}
    </Wrapper>
  );
}

export function Heading({ eyebrow, title, action, onAction, subtitle }) {
  const { theme, settings } = useTheme();
  return (
    <View style={styles.heading}>
      <View style={{ flex: 1 }}>
        {eyebrow ? <Text style={[styles.eyebrow, { color: theme.b, fontSize: 11 * theme.fontScale }]}>{eyebrow}</Text> : null}
        <Text
          numberOfLines={2}
          style={[styles.title, { color: theme.ink, fontSize: (eyebrow ? 30 : 26) * theme.fontScale }]}
        >
          {title}
        </Text>
        {subtitle ? <Text style={[styles.subtitle, { color: theme.dim }]}>{subtitle}</Text> : null}
      </View>
      {action ? (
        <TouchableOpacity onPress={onAction} hitSlop={10} style={styles.action}>
          <Text style={[styles.actionText, { color: theme.b }]}>{action}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export function Chip({ label, active, onPress, icon }) {
  const { theme, settings } = useTheme();
  return (
    <TouchableOpacity
      onPress={onPress}
      style={[
        styles.chip,
        {
          backgroundColor: active ? theme.a : theme.card,
          borderColor: active ? theme.a : theme.line,
          borderRadius: settings.squareCorners ? 0 : 999,
        },
      ]}
    >
      {icon ? <Icon name={icon} size={14} color={active ? '#fff' : theme.dim} /> : null}
      <Text numberOfLines={1} style={[styles.chipText, { color: active ? '#fff' : theme.dim }]}>{label}</Text>
    </TouchableOpacity>
  );
}

export function Button({ label, onPress, primary, danger, icon, style, disabled }) {
  const { theme, settings } = useTheme();
  const bg = primary ? theme.a : danger ? theme.danger : theme.card;
  return (
    <TouchableOpacity
      onPress={disabled ? undefined : onPress}
      disabled={disabled}
      activeOpacity={0.86}
      style={[
        styles.button,
        { backgroundColor: bg, borderColor: theme.line, borderRadius: settings.squareCorners ? 0 : 12, opacity: disabled ? 0.55 : 1 },
        style,
      ]}
    >
      {icon ? <Icon name={icon} size={17} color={primary ? '#fff' : theme.ink} /> : null}
      <Text style={[styles.buttonText, { color: primary ? '#fff' : danger ? '#fff' : theme.ink }]}>{label}</Text>
    </TouchableOpacity>
  );
}

export function Tile({ track, title, subtitle, onPress, size = 132 }) {
  const { theme, settings } = useTheme();
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.86}
      style={[styles.tile, { width: size, borderRadius: settings.squareCorners ? 0 : 12 }]}
    >
      <Cover track={track} size={size} radius={settings.squareCorners ? 0 : 12} />
      <Text numberOfLines={2} style={[styles.tileTitle, { color: theme.ink }]}>
        {title || track?.title || 'Untitled'}
      </Text>
      {subtitle ? <Text numberOfLines={1} style={[styles.tileSub, { color: theme.dim }]}>{subtitle}</Text> : null}
    </TouchableOpacity>
  );
}

export function Section({ title, action, onAction, children, horizontal }) {
  const { theme } = useTheme();
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <Text style={[styles.sectionTitle, { color: theme.ink }]}>{title}</Text>
        {action ? (
          <TouchableOpacity onPress={onAction} hitSlop={8}>
            <Text style={[styles.sectionAction, { color: theme.b }]}>{action}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {horizontal ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rail}>
          {children}
        </ScrollView>
      ) : (
        <View>{children}</View>
      )}
    </View>
  );
}

export function Empty({ icon = 'library', title, text, action, onAction }) {
  const { theme } = useTheme();
  return (
    <View style={styles.empty}>
      <Icon name={icon} size={38} color={theme.dim} />
      <Text style={[styles.emptyTitle, { color: theme.ink }]}>{title}</Text>
      {text ? <Text style={[styles.emptyText, { color: theme.dim }]}>{text}</Text> : null}
      {action ? <Button label={action} onPress={onAction} primary style={{ marginTop: 16 }} /> : null}
    </View>
  );
}

export function Card({ children, style }) {
  const { theme, settings } = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.line, borderRadius: settings.squareCorners ? 0 : 14 }, style]}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, height: '100dvh', maxHeight: '100dvh', flexShrink: 0, paddingHorizontal: 16 },
  heading: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', alignItems: 'center', gap: 12, marginBottom: 14, marginTop: 2 },
  eyebrow: { fontWeight: '900', letterSpacing: 1.6, textTransform: 'uppercase', marginBottom: 2 },
  title: { fontWeight: '900', letterSpacing: -0.8, flexShrink: 1 },
  subtitle: { fontSize: 13, marginTop: 4, flexShrink: 1 },
  action: { paddingVertical: 6, paddingHorizontal: 4, flexShrink: 0 },
  actionText: { fontSize: 13, fontWeight: '800' },
  chip: { borderWidth: 1, paddingVertical: 8, paddingHorizontal: 13, marginRight: 0, flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0, flexGrow: 0, maxWidth: '100%' },
  chipText: { fontSize: 12, fontWeight: '800' },
  button: { borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 10, paddingHorizontal: 12, minWidth: 0, flexShrink: 1, flexWrap: 'wrap' },
  buttonText: { fontSize: 13, fontWeight: '800', flexShrink: 1, maxWidth: '100%', overflowWrap: 'anywhere' },
  tile: { marginRight: 0 },
  tileTitle: { fontSize: 13, fontWeight: '700', marginTop: 7 },
  tileSub: { fontSize: 11, marginTop: 2 },
  section: { marginBottom: 20 },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 10 },
  sectionTitle: { fontSize: 18, fontWeight: '900', letterSpacing: -0.4, flexShrink: 1 },
  sectionAction: { fontSize: 12, fontWeight: '800', flexShrink: 0 },
  rail: { paddingRight: 8, gap: 12 },
  empty: { alignItems: 'center', justifyContent: 'center', paddingVertical: 44, gap: 8 },
  emptyTitle: { fontSize: 17, fontWeight: '800', marginTop: 8, textAlign: 'center' },
  emptyText: { fontSize: 13, textAlign: 'center', paddingHorizontal: 24 },
  card: { borderWidth: 1, padding: 14, marginBottom: 12, minWidth: 0, width: '100%', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', alignContent: 'start', gap: 10 },
});
