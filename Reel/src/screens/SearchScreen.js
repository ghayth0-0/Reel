import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { useLibrary } from '../store/useLibrary';
import { useTheme } from '../theme/ThemeContext';
import { getPref, setPref } from '../store/prefs';
import { normalizeText } from '../services/matcher';
import { getCustomLyrics } from '../services/backup';
import { playList } from '../services/actions';
import { enqueueTrack } from '../services/playback';
import { searchOnline } from '../services/onlineCatalog';
import { rankLearned } from '../services/learningRanker';
import { playOnlineResult, downloadOnlineItem, downloadTrackList } from '../services/onlineActions';
import {
  searchArtists,
  searchAlbums,
  getArtistTopTracks,
  getArtistAlbums,
  getAlbumTracks,
  getTopCharts,
  getSimilarArtists,
  getSimilarSongs,
  resolveArtistGenre,
} from '../services/metadataCatalog';
import TrackRow from '../components/TrackRow';
import OnlineResults from '../components/OnlineResults';
import Cover from '../components/Cover';
import { Chip, Empty, Heading, Screen, Section, Tile } from '../components/UI';
import { Icon } from '../components/Icons';

const SEARCH_TABS = [
  ['all', 'All'],
  ['songs', 'Songs'],
  ['artists', 'Artists'],
  ['albums', 'Albums'],
  ['top', 'Top'],
];

const BROWSE = [
  ['Songs', 'play'],
  ['Artists', 'library'],
  ['Albums', 'storage'],
  ['Playlists', 'queue'],
  ['Folders', 'folder'],
];

function MetaCard({ item, kind, onPress, theme, r }) {
  const title = item.title || item.name || 'Untitled';
  const sub = kind === 'artist'
    ? (item.genre || item.subtitle || 'Artist')
    : [item.artist, item.year, item.trackCount ? `${item.trackCount} songs` : ''].filter(Boolean).join('  •  ');
  return (
    <TouchableOpacity
      onPress={onPress}
      accessibilityLabel={`Open ${title}`}
      style={[styles.metaCard, { backgroundColor: theme.card, borderColor: theme.line, borderRadius: r }]}
    >
      <Cover
        track={{ title, artist: item.artist || item.name || '', cover_url: item.coverUrl || '' }}
        size={52}
        radius={kind === 'artist' ? 26 : 8}
      />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={[styles.metaTitle, { color: theme.ink }]}>{title}</Text>
        <Text numberOfLines={1} style={[styles.metaSub, { color: theme.dim }]}>{sub || (kind === 'artist' ? 'Artist' : 'Album')}</Text>
      </View>
      <Icon name="back" size={15} color={theme.dim} style={{ transform: [{ rotate: '180deg' }] }} />
    </TouchableOpacity>
  );
}

export default function SearchScreen() {
  const { theme, settings, patch } = useTheme();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('all');
  const [focused, setFocused] = useState(false);
  const [recent, setRecent] = useState(() => getPref('recentSearches', []));
  const [onlineResults, setOnlineResults] = useState([]);
  const [visibleCount, setVisibleCount] = useState(20);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [batchBusy, setBatchBusy] = useState(false);
  const [downloadingId, setDownloadingId] = useState('');
  const [showReplicas, setShowReplicas] = useState(false);
  const [artistResults, setArtistResults] = useState([]);
  const [albumResults, setAlbumResults] = useState([]);
  const [metaBusy, setMetaBusy] = useState(false);
  const [artistDetail, setArtistDetail] = useState(null);
  const [albumDetail, setAlbumDetail] = useState(null);
  const [detailTracks, setDetailTracks] = useState([]);
  const [detailBusy, setDetailBusy] = useState(false);
  const [artistAlbums, setArtistAlbums] = useState([]);
  const [albumsBusy, setAlbumsBusy] = useState(false);
  const [similarArtists, setSimilarArtists] = useState([]);
  const [similarTracks, setSimilarTracks] = useState([]);
  const [similarBusy, setSimilarBusy] = useState(false);
  const [topResults, setTopResults] = useState([]);
  const [chartResults, setChartResults] = useState([]);
  const [topBusy, setTopBusy] = useState(false);
  const seqRef = useRef(0);
  const metaSeqRef = useRef(0);
  const abortRef = useRef(null);
  const loadingMoreRef = useRef(false);
  const tracks = useLibrary((s) => s.tracks);
  const playlists = useLibrary((s) => s.playlists);
  const showToast = useLibrary((s) => s.showToast);
  const setMenuTrack = useLibrary((s) => s.setMenuTrack);
  const r = settings.squareCorners ? 0 : 10;

  const norm = normalizeText(query);
  const real = useMemo(() => tracks.filter((t) => !t.missing && t.path), [tracks]);
  const localMatches = useMemo(() => {
    if (!norm) return [];
    return real.filter((t) => {
      const hay = normalizeText(`${t.title} ${t.artist} ${t.album} ${t.genre}`);
      if (hay.includes(norm)) return true;
      let lyr = null;
      try { lyr = getCustomLyrics(t.id); } catch { lyr = null; }
      return lyr ? normalizeText(lyr).includes(norm) : false;
    });
  }, [norm, real]);

  const localArtists = useMemo(() => {
    const by = new Map();
    real.forEach((t) => {
      const name = t.artist || 'Unknown artist';
      const key = normalizeText(name);
      if (!by.has(key)) by.set(key, { key, name, items: [] });
      by.get(key).items.push(t);
    });
    return Array.from(by.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [real]);

  const localAlbums = useMemo(() => {
    const by = new Map();
    real.forEach((t) => {
      const key = normalizeText(`${t.album || 'Unknown album'}::${t.artist || 'Unknown artist'}`);
      if (!by.has(key)) by.set(key, { key, name: t.album || 'Unknown album', artist: t.artist, items: [] });
      by.get(key).items.push(t);
    });
    return Array.from(by.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [real]);

  const record = (text) => {
    const q = text.trim();
    if (!q) return;
    const list = [q, ...recent.filter((item) => normalizeText(item) !== normalizeText(q))].slice(0, 8);
    setRecent(list);
    setPref('recentSearches', list);
    patch({ recentSearches: list });
  };

  useEffect(() => {
    setArtistDetail(null);
    setAlbumDetail(null);
    setDetailTracks([]);
    setArtistAlbums([]);
    setSimilarArtists([]);
    setSimilarTracks([]);
  }, [query]);

  useEffect(() => {
    if (tab !== 'songs' && tab !== 'all') return undefined;
    abortRef.current?.abort?.();
    const controller = new AbortController();
    abortRef.current = controller;
    const q = query.trim();
    if (!q) {
      setOnlineResults([]);
      setSearched(false);
      setSearching(false);
      return undefined;
    }
    const seq = ++seqRef.current;
    setSearching(true);
    setVisibleCount(20);
    const timer = setTimeout(async () => {
      try {
        const res = await searchOnline(q, {
          limit: 20,
          signal: controller.signal,
          hideReplicas: !showReplicas,
          onPartial: (partial) => {
            if (seqRef.current === seq) {
              setOnlineResults(partial);
              setSearched(true);
            }
          },
        });
        if (seqRef.current === seq) setOnlineResults(res);
      } catch {
        if (seqRef.current === seq && !controller.signal.aborted) {
          setOnlineResults([]);
          setSearched(true);
        }
      } finally {
        if (seqRef.current === seq) setSearching(false);
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, tab, showReplicas]);

  useEffect(() => {
    if (tab !== 'artists' && tab !== 'albums') return undefined;
    const q = query.trim();
    if (!q) {
      setArtistResults([]);
      setAlbumResults([]);
      setMetaBusy(false);
      return undefined;
    }
    const controller = new AbortController();
    const seq = ++metaSeqRef.current;
    setMetaBusy(true);
    const timer = setTimeout(async () => {
      try {
        if (tab === 'artists') setArtistResults(await searchArtists(q, { limit: 40, signal: controller.signal }));
        else setAlbumResults(await searchAlbums(q, { limit: 40, signal: controller.signal }));
      } catch {
        if (seq === metaSeqRef.current) {
          if (tab === 'artists') setArtistResults([]);
          else setAlbumResults([]);
        }
      } finally {
        if (seq === metaSeqRef.current) setMetaBusy(false);
      }
    }, 220);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, tab]);

  useEffect(() => {
    if (tab !== 'top') return undefined;
    const q = query.trim();
    const controller = new AbortController();
    const seq = ++metaSeqRef.current;
    setTopBusy(true);
    const timer = setTimeout(async () => {
      const [ranked, charts] = await Promise.allSettled([
        q ? searchOnline(q, { limit: 40, signal: controller.signal, hideReplicas: true })
          .then((res) => rankLearned(res, q).slice(0, 30))
          : Promise.resolve([]),
        getTopCharts({ limit: 25, signal: controller.signal }),
      ]);
      if (seq === metaSeqRef.current) {
        setTopResults(ranked.status === 'fulfilled' ? ranked.value : []);
        setChartResults(charts.status === 'fulfilled' ? charts.value : []);
        setTopBusy(false);
      }
    }, q ? 220 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, tab]);

  const loadMore = useCallback(async () => {
    if ((tab !== 'songs' && tab !== 'all') || loadingMoreRef.current) return;
    const q = query.trim();
    if (!q) return;
    if (visibleCount < onlineResults.length) {
      setVisibleCount((v) => v + 20);
      return;
    }
    if (onlineResults.length >= 200 || searching) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const next = Math.min(200, onlineResults.length + 40);
      const more = await searchOnline(q, {
        limit: next,
        signal: abortRef.current?.signal,
        hideReplicas: !showReplicas,
        bypassCache: true,
      });
      setOnlineResults(more);
      setVisibleCount((v) => Math.max(v + 20, Math.min(next, more.length)));
    } catch {
      showToast('No more songs found');
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [tab, query, visibleCount, onlineResults.length, searching, showReplicas, showToast]);

  const downloadWhole = async (list, label = 'songs') => {
    setBatchBusy(true);
    try {
      await downloadTrackList(list, showToast, { label });
    } finally {
      setBatchBusy(false);
    }
  };

  const handleDownload = async (item) => {
    setDownloadingId(item?.id);
    try {
      await downloadOnlineItem(item, showToast);
    } finally {
      setDownloadingId('');
    }
  };

  const openArtist = async (artist) => {
    setArtistDetail(artist);
    setAlbumDetail(null);
    setDetailTracks([]);
    setArtistAlbums([]);
    setSimilarArtists([]);
    setSimilarTracks([]);
    setDetailBusy(true);
    setAlbumsBusy(true);
    setSimilarBusy(true);
    const [top, albums, genre] = await Promise.allSettled([
      getArtistTopTracks(artist, { limit: 30 }),
      getArtistAlbums(artist, { limit: 50 }),
      artist?.genre && artist.genre !== 'Artist' ? Promise.resolve(artist.genre) : resolveArtistGenre(artist),
    ]);
    const topTracks = top.status === 'fulfilled' ? top.value : [];
    const artistId = String(artist?.id || '');
    const browseId = String(artist?.browseId || (artistId.startsWith('UC') ? artistId : '') || topTracks.find((x) => x.artistBrowseId)?.artistBrowseId || '');
    const enriched = browseId ? { ...artist, browseId } : artist;
    setDetailTracks(topTracks);
    if (top.status !== 'fulfilled') showToast('No songs found for this artist');
    if (albums.status === 'fulfilled') setArtistAlbums(albums.value);
    else showToast('No albums found');
    if (genre.status === 'fulfilled' && genre.value) {
      setArtistDetail((cur) => (cur && (cur.name || cur.title) === (artist.name || artist.title) ? { ...cur, genre: genre.value, browseId } : cur));
    }
    const [simArtists, simTracks] = await Promise.allSettled([
      getSimilarArtists(enriched, { limit: 12 }),
      getSimilarSongs(enriched, { limit: 20 }),
    ]);
    if (simArtists.status === 'fulfilled') setSimilarArtists(simArtists.value);
    if (simTracks.status === 'fulfilled') setSimilarTracks(simTracks.value);
    setDetailBusy(false);
    setAlbumsBusy(false);
    setSimilarBusy(false);
  };

  const openAlbum = async (album) => {
    setAlbumDetail(album);
    setArtistDetail(null);
    setDetailTracks([]);
    setDetailBusy(true);
    try {
      setDetailTracks(await getAlbumTracks(album, { limit: 100 }));
    } catch {
      showToast('Could not load album tracks');
    } finally {
      setDetailBusy(false);
    }
  };

  const hasMore = (tab === 'songs' || tab === 'all') && !!query.trim()
    && (visibleCount < onlineResults.length || onlineResults.length < 200);

  const localSection = (list, title = 'On this phone') => (
    <Section
      title={`${title} (${list.length})`}
      action="Play all"
      onAction={() => playList(list, 0, (m) => showToast(m))}
    >
      {list.map((t) => (
        <TrackRow
          key={t.id}
          track={t}
          compact
          onPlay={() => playList(list, list.indexOf(t), (m) => showToast(m))}
          onMore={() => setMenuTrack(t)}
          onLike={(id) => useLibrary.getState().toggleLike(id)}
          onEnqueue={() => enqueueTrack(t).then(() => showToast(`Queued ${t.title}`)).catch(() => showToast('Could not queue'))}
        />
      ))}
    </Section>
  );

  return (
    <Screen noScroll style={styles.fill}>
      <Heading title="Search" subtitle="Your music, artists, albums & top hits" />

      <View
        style={[
          styles.field,
          {
            backgroundColor: theme.card,
            borderColor: focused ? theme.b : theme.line,
            borderRadius: settings.squareCorners ? 0 : 14,
          },
        ]}
      >
        <Icon name="search" size={20} color={focused ? theme.b : theme.dim} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onSubmitEditing={() => record(query)}
          placeholder="Search artist, album or song"
          placeholderTextColor={theme.dim}
          style={[styles.input, { color: theme.ink }]}
          autoCorrect={false}
        />
        {query ? (
          <TouchableOpacity onPress={() => setQuery('')} hitSlop={8} accessibilityLabel="Clear search">
            <Icon name="close" size={18} color={theme.dim} />
          </TouchableOpacity>
        ) : null}
      </View>

      {query.trim() ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabRow} contentContainerStyle={styles.tabRowContent}>
          {SEARCH_TABS.map(([key, label]) => (
            <TouchableOpacity
              key={key}
              onPress={() => setTab(key)}
              accessibilityLabel={label}
              style={[styles.tabBtn, { backgroundColor: tab === key ? theme.a : theme.card, borderColor: tab === key ? theme.a : theme.line, borderRadius: r }]}
            >
              <Text style={[styles.tabText, { color: tab === key ? '#fff' : theme.dim }]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      ) : null}

      <ScrollView
        style={{ flex: 1 }}
        showsVerticalScrollIndicator={false}
        onEndReached={() => { if (hasMore) loadMore(); }}
        onEndReachedThreshold={0.6}
        contentContainerStyle={{ paddingBottom: insets.bottom + 190, paddingTop: 12 }}
      >
        {!query.trim() ? (
          <>
            {recent.length ? (
              <Section title="Recent searches">
                <View style={styles.chips}>
                  {recent.map((item) => (
                    <Chip key={item} label={item} onPress={() => setQuery(item)} />
                  ))}
                  <Chip label="Clear" onPress={() => { setRecent([]); setPref('recentSearches', []); patch({ recentSearches: [] }); }} />
                </View>
              </Section>
            ) : null}
            <Section title="Your music">
              <View style={styles.cats}>
                {BROWSE.map(([label, icon]) => (
                  <TouchableOpacity
                    key={label}
                    onPress={() => navigation.navigate('Library', { tab: label })}
                    style={[styles.cat, { backgroundColor: theme.card, borderColor: theme.line, borderRadius: settings.squareCorners ? 0 : 12 }]}
                  >
                    <Icon name={icon} size={22} color={theme.b} />
                    <Text style={[styles.catText, { color: theme.ink }]}>{label}</Text>
                    <Text style={[styles.catSub, { color: theme.dim }]}>
                      {label === 'Songs' ? `${real.length} songs`
                        : label === 'Artists' ? `${localArtists.length} artists`
                          : label === 'Albums' ? `${localAlbums.length} albums`
                            : label === 'Playlists' ? `${playlists.length} playlists`
                              : 'Folders'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </Section>
          </>
        ) : null}

        {query.trim() && (tab === 'all' || tab === 'songs') ? (
          <View>
            {localMatches.length ? localSection(localMatches, 'On this phone') : null}
            <OnlineResults
              results={onlineResults.slice(0, visibleCount)}
              totalCount={onlineResults.length}
              searching={searching}
              batchBusy={batchBusy}
              loadingMore={loadingMore}
              hasMore={hasMore}
              onLoadMore={loadMore}
              downloadingId={downloadingId}
              searched={searched}
              query={query}
              alwaysHeader
              downloadLabel="Download all"
              showReplicas={showReplicas}
              onToggleReplicas={() => setShowReplicas((v) => !v)}
              onPlay={(i) => { record(query); playOnlineResult(onlineResults.slice(0, visibleCount), i, showToast); }}
              onDownload={handleDownload}
              onDownloadAll={() => downloadWhole(onlineResults, 'songs')}
            />
          </View>
        ) : null}

        {query.trim() && tab === 'all' ? (
          <View>
            {localArtists.some((g) => normalizeText(g.name).includes(norm)) ? (
              <Section title="Your artists" action="See all" onAction={() => setTab('artists')}>
                {localArtists.filter((g) => normalizeText(g.name).includes(norm)).slice(0, 4).map((g) => (
                  <Tile
                    key={g.key}
                    track={g.items[0]}
                    title={g.name}
                    subtitle={`${g.items.length} songs`}
                    size={140}
                    onPress={() => playList(g.items, 0, (m) => showToast(m))}
                  />
                ))}
              </Section>
            ) : null}
            {localAlbums.some((g) => normalizeText(`${g.name} ${g.artist || ''}`).includes(norm)) ? (
              <Section title="Your albums" action="See all" onAction={() => setTab('albums')}>
                {localAlbums.filter((g) => normalizeText(`${g.name} ${g.artist || ''}`).includes(norm)).slice(0, 4).map((g) => (
                  <Tile
                    key={g.key}
                    track={g.items[0]}
                    title={g.name}
                    subtitle={`${g.items.length} songs`}
                    size={140}
                    onPress={() => playList(g.items, 0, (m) => showToast(m))}
                  />
                ))}
              </Section>
            ) : null}
            {artistResults.length ? (
              <Section title="Artists" action="See all" onAction={() => setTab('artists')}>
                {artistResults.slice(0, 6).map((item) => (
                  <MetaCard key={item.id} item={item} kind="artist" onPress={() => openArtist(item)} theme={theme} r={r} />
                ))}
              </Section>
            ) : null}
            {albumResults.length ? (
              <Section title="Albums" action="See all" onAction={() => setTab('albums')}>
                {albumResults.slice(0, 6).map((item) => (
                  <MetaCard key={item.id} item={item} kind="album" onPress={() => openAlbum(item)} theme={theme} r={r} />
                ))}
              </Section>
            ) : null}
          </View>
        ) : null}

        {query.trim() && (tab === 'artists' || tab === 'albums') && (artistDetail || albumDetail) ? (
          <View>
            {artistDetail ? (
              <View>
                <View style={styles.detailHead}>
                  <TouchableOpacity onPress={() => { setArtistDetail(null); setDetailTracks([]); setArtistAlbums([]); setSimilarArtists([]); setSimilarTracks([]); }} style={styles.detailBack}>
                    <Icon name="back" size={16} color={theme.b} />
                    <Text style={[styles.detailBackText, { color: theme.b }]}>Artists</Text>
                  </TouchableOpacity>
                  <View style={styles.artistHero}>
                    <Cover
                      track={{ title: artistDetail.name, artist: artistDetail.name, cover_url: artistDetail.coverUrl || '' }}
                      size={92}
                      radius={46}
                    />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[styles.artistEyebrow, { color: theme.b }]}>ARTIST</Text>
                      <Text numberOfLines={2} style={[styles.detailTitle, { color: theme.ink }]}>{artistDetail.name}</Text>
                      <Text numberOfLines={1} style={[styles.metaSub, { color: theme.dim }]}>{artistDetail.genre || artistDetail.subtitle || 'Artist'}</Text>
                    </View>
                  </View>
                  <View style={styles.detailActions}>
                    <TouchableOpacity
                      onPress={() => playOnlineResult(detailTracks, 0, showToast)}
                      style={[styles.pill, { backgroundColor: theme.a, borderRadius: r }]}
                    >
                      <Icon name="play" size={14} color="#fff" />
                      <Text style={styles.pillText}>Play top</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => downloadWhole(detailTracks, 'artist songs')}
                      disabled={batchBusy || !detailTracks.length}
                      style={[styles.pill, { backgroundColor: theme.card, borderColor: theme.line, borderWidth: 1, borderRadius: r }]}
                    >
                      <Icon name="download" size={14} color={theme.ink} />
                      <Text style={[styles.pillText, { color: theme.ink }]}>Download artist</Text>
                    </TouchableOpacity>
                  </View>
                </View>
                <OnlineResults
                  results={detailTracks}
                  searching={detailBusy}
                  searched={!detailBusy}
                  query={artistDetail.name}
                  alwaysHeader
                  downloadLabel="Download artist"
                  onPlay={(i) => playOnlineResult(detailTracks, i, showToast)}
                  onDownload={handleDownload}
                  onDownloadAll={() => downloadWhole(detailTracks, 'artist songs')}
                />
                <Section
                  title={`Albums${artistAlbums.length ? ` (${artistAlbums.length})` : ''}`}
                >
                  {albumsBusy ? <View style={styles.busy}><ActivityIndicator color={theme.b} /><Text style={[styles.busyText, { color: theme.dim }]}>Loading albums…</Text></View> : null}
                  <View style={styles.grid}>
                    {artistAlbums.map((al) => (
                      <Tile
                        key={al.id}
                        track={{ title: al.title, artist: al.artist, cover_url: al.coverUrl || '' }}
                        title={al.title}
                        subtitle={`${al.year || ''} ${/ep\b/i.test(al.title) ? '· EP' : '· Album'}`.trim()}
                        size={148}
                        onPress={() => openAlbum(al)}
                      />
                    ))}
                  </View>
                  {!albumsBusy && !artistAlbums.length ? <Empty title="No albums found" /> : null}
                </Section>
                {similarBusy ? <View style={styles.busy}><ActivityIndicator color={theme.b} /><Text style={[styles.busyText, { color: theme.dim }]}>Loading similar music…</Text></View> : null}
                {similarArtists.length ? (
                  <Section title={`Fans also like (${similarArtists.length})`}>
                    <View style={styles.grid}>
                      {similarArtists.map((sa) => (
                        <Tile
                          key={sa.id}
                          track={{ title: sa.name || sa.title, artist: sa.name || sa.title, cover_url: sa.coverUrl || '' }}
                          title={sa.name || sa.title}
                          subtitle={sa.genre || 'Artist'}
                          size={148}
                          onPress={() => openArtist(sa)}
                        />
                      ))}
                    </View>
                  </Section>
                ) : null}
                {similarTracks.length ? (
                  <OnlineResults
                    results={similarTracks}
                    searching={similarBusy}
                    searched={!similarBusy}
                    query={artistDetail.name}
                    alwaysHeader
                    headerTitle="Similar songs"
                    downloadLabel="Download similar"
                    onPlay={(i) => playOnlineResult(similarTracks, i, showToast)}
                    onDownload={handleDownload}
                    onDownloadAll={() => downloadWhole(similarTracks, 'similar songs')}
                  />
                ) : null}
              </View>
            ) : (
              <View>
                <View style={styles.detailHead}>
                  <TouchableOpacity onPress={() => { setAlbumDetail(null); setDetailTracks([]); }} style={styles.detailBack}>
                    <Icon name="back" size={16} color={theme.b} />
                    <Text style={[styles.detailBackText, { color: theme.b }]}>Albums</Text>
                  </TouchableOpacity>
                  <View style={styles.artistHero}>
                    <Cover
                      track={{ title: albumDetail.title, artist: albumDetail.artist, cover_url: albumDetail.coverUrl || '' }}
                      size={92}
                      radius={8}
                    />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[styles.artistEyebrow, { color: theme.b }]}>ALBUM</Text>
                      <Text numberOfLines={2} style={[styles.detailTitle, { color: theme.ink }]}>{albumDetail.title}</Text>
                      <Text numberOfLines={1} style={[styles.metaSub, { color: theme.dim }]}>{albumDetail.artist} {albumDetail.year ? `· ${albumDetail.year}` : ''}</Text>
                    </View>
                  </View>
                </View>
                <OnlineResults
                  results={detailTracks}
                  searching={detailBusy}
                  searched={!detailBusy}
                  query={albumDetail.title}
                  alwaysHeader
                  downloadLabel="Download album"
                  onPlay={(i) => playOnlineResult(detailTracks, i, showToast)}
                  onDownload={handleDownload}
                  onDownloadAll={() => downloadWhole(detailTracks, 'album')}
                />
              </View>
            )}
          </View>
        ) : null}

        {query.trim() && tab === 'artists' && !artistDetail ? (
          <View>
            {metaBusy ? <View style={styles.busy}><ActivityIndicator color={theme.b} /><Text style={[styles.busyText, { color: theme.dim }]}>Searching artists…</Text></View> : null}
            {!metaBusy && !artistResults.length ? <Empty icon="search" title="No artists found" text="Try a different name." /> : null}
            {artistResults.map((item) => (
              <MetaCard key={item.id} item={item} kind="artist" onPress={() => openArtist(item)} theme={theme} r={r} />
            ))}
            {artistResults.length ? (
              <TouchableOpacity
                onPress={() => downloadWhole(artistResults.slice(0, 10).map((a) => ({ ...a, title: a.name, resolveQuery: a.name })), 'artist hits')}
                style={[styles.wideBtn, { backgroundColor: theme.a, borderRadius: r }]}
              >
                <Icon name="download" size={15} color="#fff" />
                <Text style={styles.wideBtnText}>Download top artists' hits</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        {query.trim() && tab === 'albums' && !albumDetail ? (
          <View>
            {metaBusy ? <View style={styles.busy}><ActivityIndicator color={theme.b} /><Text style={[styles.busyText, { color: theme.dim }]}>Searching albums…</Text></View> : null}
            {!metaBusy && !albumResults.length ? <Empty icon="search" title="No albums found" text="Try a different album name." /> : null}
            {albumResults.map((item) => (
              <MetaCard key={item.id} item={item} kind="album" onPress={() => openAlbum(item)} theme={theme} r={r} />
            ))}
          </View>
        ) : null}

        {query.trim() && tab === 'top' ? (
          <View>
            <OnlineResults
              results={topResults}
              searching={topBusy}
              searched={!topBusy}
              query={query}
              alwaysHeader
              downloadLabel="Download top"
              onPlay={(i) => playOnlineResult(topResults, i, showToast)}
              onDownload={handleDownload}
              onDownloadAll={() => downloadWhole(topResults, 'top songs')}
            />
            {chartResults.length ? (
              <View style={{ marginTop: 18 }}>
                <OnlineResults
                  results={chartResults}
                  searching={false}
                  searched
                  query="top charts"
                  alwaysHeader
                  downloadLabel="Download charts"
                  onPlay={(i) => playOnlineResult(chartResults, i, showToast)}
                  onDownload={handleDownload}
                  onDownloadAll={() => downloadWhole(chartResults, 'top charts')}
                />
              </View>
            ) : null}
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  tabRow: { flexGrow: 0, marginBottom: 8 },
  tabRowContent: { gap: 6, paddingRight: 10, paddingTop: 10 },
  tabBtn: { borderWidth: 1, paddingHorizontal: 14, paddingVertical: 8 },
  tabText: { fontSize: 12, fontWeight: '800' },
  field: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, paddingHorizontal: 14, height: 48 },
  input: { flex: 1, fontSize: 15, fontWeight: '600' },
  busy: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12 },
  busyText: { fontSize: 12, fontWeight: '700' },
  metaCard: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, padding: 10, marginBottom: 8 },
  metaTitle: { fontSize: 14, fontWeight: '800' },
  metaSub: { fontSize: 12, marginTop: 3 },
  wideBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12, marginTop: 8 },
  wideBtnText: { fontSize: 13, fontWeight: '900', color: '#fff' },
  detailHead: { marginBottom: 8 },
  detailBack: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 10 },
  detailBackText: { fontSize: 12, fontWeight: '900' },
  artistHero: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  artistEyebrow: { fontSize: 10, fontWeight: '900', letterSpacing: 1.4 },
  detailTitle: { fontSize: 22, fontWeight: '900', marginTop: 4 },
  detailActions: { flexDirection: 'row', gap: 8, marginTop: 14 },
  pill: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 10 },
  pillText: { fontSize: 12, fontWeight: '900', color: '#fff' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  cats: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  cat: { flex: 1, minWidth: 130, borderWidth: 1, padding: 16, gap: 8 },
  catText: { fontSize: 14, fontWeight: '800' },
  catSub: { fontSize: 11, fontWeight: '700' },
});
