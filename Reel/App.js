import { Component, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer, useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useLibrary } from './src/store/useLibrary';
import { ThemeProvider, useTheme } from './src/theme/ThemeContext';
import { setupTrackPlayer, TrackPlayer, loadTrackPaused } from './src/services/playback';
import { hydrateFileUrls } from 'react-native-fs';
import playbackService from './src/services/playbackService';
import { getPref } from './src/store/prefs';
import { requestAudioPermissions } from './src/services/scanner';
import HomeScreen from './src/screens/HomeScreen';
import SearchScreen from './src/screens/SearchScreen';
import LibraryScreen from './src/screens/LibraryScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import PlayerScreen from './src/screens/PlayerScreen';
import PlaylistScreen from './src/screens/PlaylistScreen';
import QueueScreen from './src/screens/QueueScreen';
import ImportScreen from './src/screens/ImportScreen';
import SpotifyPlaylistScreen from './src/screens/SpotifyPlaylistScreen';
import StorageScreen from './src/screens/StorageScreen';
import SplashScreen from './src/screens/SplashScreen';
import MiniPlayer from './src/components/MiniPlayer';
import Toast from './src/components/Toast';
import Grain from './src/components/Grain';
import TrackMenu from './src/components/TrackMenu';
import { Icon } from './src/components/Icons';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

function Tabs() {
  const { theme } = useTheme();
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarStyle: {
          backgroundColor: theme.glass,
          borderTopColor: theme.line,
          height: 58,
          paddingBottom: 4,
        },
        tabBarActiveTintColor: theme.b,
        tabBarInactiveTintColor: theme.dim,
        tabBarLabelStyle: { fontSize: 10, fontWeight: '800' },
        tabBarIcon: ({ color, focused }) => {
          const map = { Home: 'home', Search: 'search', Library: 'library', Settings: 'settings' };
          return <Icon name={map[route.name] || 'home'} size={focused ? 23 : 20} color={color} />;
        },
      })}
    >
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen name="Search" component={SearchScreen} />
      <Tab.Screen name="Library" component={LibraryScreen} />
      <Tab.Screen name="Settings" component={SettingsScreen} />
    </Tab.Navigator>
  );
}

function RootStack() {
  const { theme } = useTheme();
  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: theme.bg },
        animation: 'slide_from_bottom',
      }}
    >
      <Stack.Screen name="Main" component={Tabs} />
      <Stack.Screen name="Player" component={PlayerScreen} options={{ animation: 'slide_from_bottom' }} />
      <Stack.Screen name="Playlist" component={PlaylistScreen} options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="Queue" component={QueueScreen} />
      <Stack.Screen name="Import" component={ImportScreen} />
      <Stack.Screen name="SpotifyPlaylist" component={SpotifyPlaylistScreen} />
      <Stack.Screen name="Storage" component={StorageScreen} />
    </Stack.Navigator>
  );
}

function GlobalMiniPlayer({ current }) {
  return current === 'Player' ? null : <MiniPlayer />;
}

const TAB_ITEMS = [
  ['Home', 'home'],
  ['Search', 'search'],
  ['Library', 'library'],
  ['Settings', 'settings'],
];

function GlobalNavBar({ visible }) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  if (!visible) return null;
  const goTab = (name) => navigation.navigate('Main', { screen: name });
  return (
    <View
      style={[
        styles.globalBar,
        {
          backgroundColor: theme.glass,
          borderTopColor: theme.line,
          height: 58 + insets.bottom,
          paddingBottom: insets.bottom,
        },
      ]}
    >
      <TouchableOpacity
        onPress={() => navigation.goBack()}
        accessibilityLabel="Go back"
        style={styles.globalBack}
      >
        <Icon name="back" size={19} color={theme.b} />
        <Text style={[styles.globalBackText, { color: theme.b }]}>Back</Text>
      </TouchableOpacity>
      <View style={styles.globalTabs}>
        {TAB_ITEMS.map(([name, icon]) => (
          <TouchableOpacity
            key={name}
            onPress={() => goTab(name)}
            accessibilityLabel={`Go to ${name}`}
            style={styles.globalTab}
          >
            <Icon name={icon} size={19} color={theme.dim} />
            <Text style={[styles.globalTabText, { color: theme.dim }]}>{name}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

function Shell() {
  const { theme, settings } = useTheme();
  const hydrate = useLibrary((s) => s.hydrate);
  const loaded = useLibrary((s) => s.loaded);
  const menuTrack = useLibrary((s) => s.menuTrack);
  const menuPlaylist = useLibrary((s) => s.menuPlaylist);
  const setMenuTrack = useLibrary((s) => s.setMenuTrack);
  const [splash, setSplash] = useState(true);
  const [currentRoute, setCurrentRoute] = useState('Main');
  const navRef = useRef(null);

  useEffect(() => {
    globalThis.__REEL_NAV__ = navRef;
    return () => { delete globalThis.__REEL_NAV__; };
  }, []);

  useEffect(() => {
    let mounted = true;
    hydrateFileUrls().catch(() => {});
    Promise.resolve(hydrate()).then(() => {
      if (!mounted) return;
      return setupTrackPlayer().then(async () => {
        await TrackPlayer.registerPlaybackService(playbackService);
        const lastId = getPref('lastTrackId', null);
        const pos = getPref('lastPosition', 0);
        const track = useLibrary.getState().tracks.find((t) => String(t.id) === String(lastId));
        if (track && !track.missing && track.path) {
          await loadTrackPaused(track, pos);
        }
      });
    }).catch(() => {});
    requestAudioPermissions().catch(() => {});
    return () => { mounted = false; };
  }, [hydrate]);

  const finishSplash = useCallback(() => setSplash(false), []);

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      <StatusBar barStyle={theme.dark ? 'light-content' : 'dark-content'} backgroundColor={theme.bg} />
      <Suspense fallback={null}>
      <NavigationContainer ref={navRef} onStateChange={(state) => setCurrentRoute(state?.routes?.[state.index]?.name ?? 'Main')} theme={{ dark: theme.dark, colors: { background: theme.bg, primary: theme.b, text: theme.ink, card: theme.card, border: theme.line, notification: theme.b }, fonts: { regular: { fontFamily: 'Inter, system-ui, sans-serif', fontWeight: '400' }, medium: { fontFamily: 'Inter, system-ui, sans-serif', fontWeight: '600' }, bold: { fontFamily: 'Inter, system-ui, sans-serif', fontWeight: '700' }, heavy: { fontFamily: 'Inter, system-ui, sans-serif', fontWeight: '900' } } }}>
        <RootStack />
        <GlobalMiniPlayer current={currentRoute} />
        <GlobalNavBar visible={currentRoute !== 'Main' && currentRoute !== 'Player'} />
        <Toast />
        <TrackMenu
          track={menuTrack}
          playlist={menuPlaylist}
          visible={!!menuTrack}
          onClose={() => setMenuTrack(null)}
        />
      </NavigationContainer>
      </Suspense>
      <Grain />
      {splash ? <SplashScreen ready={loaded} onFinish={finishSplash} /> : null}
    </View>
  );
}

class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <View style={[styles.root, styles.fallback, { backgroundColor: '#0b0b0f' }]}>
          <Text style={styles.fallbackTitle}>Something went wrong</Text>
          <Text style={styles.fallbackText}>Please try again.</Text>
          <TouchableOpacity
            onPress={() => this.setState({ failed: false })}
            style={styles.fallbackBtn}
          >
            <Text style={styles.fallbackBtnText}>Try again</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <ErrorBoundary>
      <GestureHandlerRootView style={styles.root}>
        <SafeAreaProvider>
          <ThemeProvider>
            <Shell />
          </ThemeProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, height: '100dvh', minHeight: 0, overflow: 'hidden' },
  globalBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 45,
    borderTopWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
  },
  globalBack: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 8, height: 54 },
  globalBackText: { fontSize: 11, fontWeight: '900' },
  globalTabs: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  globalTab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, height: 54 },
  globalTabText: { fontSize: 9, fontWeight: '800' },
  fallback: { alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  fallbackTitle: { color: '#fff', fontSize: 20, fontWeight: '800' },
  fallbackText: { color: '#a0a0aa', fontSize: 14, textAlign: 'center' },
  fallbackBtn: { marginTop: 8, paddingVertical: 12, paddingHorizontal: 24, borderRadius: 10, backgroundColor: '#1db954' },
  fallbackBtnText: { color: '#fff', fontSize: 14, fontWeight: '800' },
});
