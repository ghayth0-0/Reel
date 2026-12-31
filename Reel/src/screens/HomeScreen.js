import { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { useLibrary } from '../store/useLibrary';
import { useTheme } from '../theme/ThemeContext';
import { greeting, playList, shuffleAndPlay } from '../services/actions';
import { resumeTrack } from '../services/playback';
import { getPref } from '../store/prefs';
import { Button, Card, Chip, Empty, Heading, Screen, Section, Tile } from '../components/UI';
import Cover from '../components/Cover';
import { Icon } from '../components/Icons';

const MOODS = ['Calm', 'Focus', 'Energy', 'Sleep'];

export default function HomeScreen() {
  const { theme } = useTheme();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const tracks = useLibrary((s) => s.tracks);
  const playlists = useLibrary((s) => s.playlists);
  const showToast = useLibrary((s) => s.showToast);

  const real = useMemo(() => tracks.filter((t) => !t.missing && t.path), [tracks]);
  const recent = useMemo(() => [...real].sort((a, b) => (b.added_at || 0) - (a.added_at || 0)).slice(0, 8), [real]);
  const played = useMemo(() => [...real].filter((t) => t.last_played_at).sort((a, b) => b.last_played_at - a.last_played_at).slice(0, 8), [real]);
  const favorites = useMemo(() => real.filter((t) => t.liked).slice(0, 8), [real]);
  const lastTrack = useMemo(() => {
    const id = getPref('lastTrackId', null);
    return real.find((t) => t.id === id) || played[0] || recent[0] || real[0] || null;
  }, [real, played, recent]);

  const weekly = useMemo(() => {
    const week = Date.now() - 7 * 86400000;
    const listened = real.filter((t) => (t.last_played_at || 0) >= week);
    const minutes = Math.round(listened.reduce((sum, t) => sum + (t.duration_ms || 0), 0) / 60000);
    return { minutes, songs: listened.length };
  }, [real]);

  const onError = (msg) => showToast(msg);

  return (
    <Screen>
      <Heading
        title={greeting()}
        subtitle={real.length ? `${real.length} songs on this phone` : 'Everything stays on this phone'}
        action="Import"
        onAction={() => navigation.navigate('Import')}
      />

      {lastTrack ? (
        <TouchableOpacity
          onPress={() => {
            const savedId = getPref('lastTrackId', null);
            if (savedId != null && String(savedId) === String(lastTrack.id)) {
              resumeTrack(lastTrack, Number(getPref('lastPosition', 0)) || 0)
                .catch(() => playList([lastTrack], 0, onError));
            } else {
              playList([lastTrack], 0, onError);
            }
          }}
          activeOpacity={0.9}
          style={[styles.hero, { backgroundColor: theme.card, borderColor: theme.line }]}
        >
          <Cover track={lastTrack} size={76} radius={10} />
          <View style={styles.heroMeta}>
            <Text style={[styles.heroEyebrow, { color: theme.b }]}>CONTINUE LISTENING</Text>
            <Text numberOfLines={1} style={[styles.heroTitle, { color: theme.ink }]}>{lastTrack.title}</Text>
            <Text numberOfLines={1} style={[styles.heroSub, { color: theme.dim }]}>{lastTrack.artist}</Text>
            <Text style={[styles.heroHint, { color: theme.a }]}>Tap to play · {lastTrack.format || 'AUDIO'}</Text>
          </View>
          <View style={[styles.heroPlay, { backgroundColor: theme.a }]}>
            <Icon name="play" size={22} color="#fff" />
          </View>
        </TouchableOpacity>
      ) : null}

      <View style={styles.quick}>
        <Button label="Shuffle all" icon="shuffleAll" primary onPress={() => shuffleAndPlay(real, onError)} style={{ flex: 1 }} />
        <Button label="Add music" icon="plus" onPress={() => navigation.navigate('Import')} style={{ flex: 1 }} />
      </View>

      {!real.length ? (
        <Empty
          icon="spark"
          title="Your crate is empty"
          text="Import your own audio files, free full tracks, or a Spotify public link / official export."
          action="Import music"
          onAction={() => navigation.navigate('Import')}
        />
      ) : null}

      <Section title="Recently added" horizontal>
        {recent.map((t) => (
          <Tile key={t.id} track={t} onPress={() => playList(real, real.indexOf(t), onError)} />
        ))}
      </Section>

      {played.length ? (
        <Section title="Recently played" horizontal>
          {played.map((t) => (
            <Tile key={t.id} track={t} onPress={() => playList(real, real.indexOf(t), onError)} />
          ))}
        </Section>
      ) : null}

      {favorites.length ? (
        <Section title="Favorites" horizontal>
          {favorites.map((t) => (
            <Tile key={t.id} track={t} onPress={() => playList(favorites, favorites.indexOf(t), onError)} />
          ))}
        </Section>
      ) : null}

      <Section title="Mood picks">
        <View style={styles.chips}>
          {MOODS.map((mood) => (
            <Chip
              key={mood}
              label={mood}
              onPress={() => {
                const pool = mood === 'Calm' ? real.filter((t) => /ambient|chill|calm|soft|slow|lofi|lo-fi/i.test(`${t.genre} ${t.title}`))
                  : mood === 'Focus' ? real.filter((t) => /focus|study|instrumental|classical|jazz/i.test(`${t.genre} ${t.title}`))
                    : mood === 'Energy' ? real.filter((t) => /rock|electronic|dance|energy|pop|hip/i.test(`${t.genre} ${t.title}`))
                      : real.filter((t) => /sleep|ambient|night|drone/i.test(`${t.genre} ${t.title}`));
                const chosen = pool.length ? pool : shufflePool(real, 8);
                shuffleAndPlay(chosen, onError);
                showToast(`${mood} · ${chosen.length} songs`);
              }}
            />
          ))}
        </View>
      </Section>

      {playlists.length ? (
        <Section title="Playlists" action="See all" onAction={() => navigation.navigate('Library')} horizontal>
          {playlists.map((p) => {
            const first = real.find((t) => t.id === p.track_ids[0]);
            return (
              <Tile
                key={p.id}
                track={first}
                title={p.name}
                subtitle={`${p.track_ids.length} songs · ${p.source === 'spotify' ? 'Spotify' : 'Local'}`}
                onPress={() => navigation.navigate('Playlist', { id: p.id })}
              />
            );
          })}
        </Section>
      ) : null}

      <Card>
        <Text style={[styles.statTitle, { color: theme.ink }]}>Weekly listening</Text>
        <View style={styles.stats}>
          <View style={styles.stat}>
            <Text style={[styles.statNum, { color: theme.a }]}>{weekly.minutes}</Text>
            <Text style={[styles.statLabel, { color: theme.dim }]}>minutes played</Text>
          </View>
          <View style={styles.stat}>
            <Text style={[styles.statNum, { color: theme.b }]}>{weekly.songs}</Text>
            <Text style={[styles.statLabel, { color: theme.dim }]}>songs</Text>
          </View>
        </View>
      </Card>
      <View style={{ height: insets.bottom }} />
    </Screen>
  );
}

function shufflePool(arr, count) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, count);
}

const styles = StyleSheet.create({
  hero: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, padding: 12, marginBottom: 12 },
  heroMeta: { flex: 1, minWidth: 0 },
  heroEyebrow: { fontSize: 10, fontWeight: '900', letterSpacing: 1.4 },
  heroTitle: { fontSize: 17, fontWeight: '900', marginTop: 4 },
  heroSub: { fontSize: 13, marginTop: 2 },
  heroHint: { fontSize: 11, fontWeight: '700', marginTop: 8 },
  heroPlay: { width: 44, height: 44, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  quick: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 22 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  statTitle: { fontSize: 15, fontWeight: '800', marginBottom: 12 },
  stats: { flexDirection: 'row', gap: 24 },
  stat: { flex: 1 },
  statNum: { fontSize: 28, fontWeight: '900' },
  statLabel: { fontSize: 12, marginTop: 4 },
});
