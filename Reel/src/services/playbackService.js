import TrackPlayer, { Event, State } from 'react-native-track-player';
import { setPref } from '../store/prefs';
import { skipBy } from './playback';

export default async function playbackService() {
  TrackPlayer.addEventListener(Event.RemotePlay, () => TrackPlayer.play());
  TrackPlayer.addEventListener(Event.RemotePause, () => TrackPlayer.pause());
  TrackPlayer.addEventListener(Event.RemoteStop, async () => {
    await TrackPlayer.pause();
    setPref('lastPosition', await TrackPlayer.getPosition());
  });
  TrackPlayer.addEventListener(Event.RemoteNext, () => TrackPlayer.skipToNext());
  TrackPlayer.addEventListener(Event.RemotePrevious, () => TrackPlayer.skipToPrevious());
  TrackPlayer.addEventListener(Event.RemoteJumpForward, (e) => skipBy(e?.interval || 10));
  TrackPlayer.addEventListener(Event.RemoteJumpBackward, (e) => skipBy(-(e?.interval || 10)));
  TrackPlayer.addEventListener(Event.RemoteSeek, (e) => TrackPlayer.seekTo(e.position));
  TrackPlayer.addEventListener(Event.PlaybackState, async (e) => {
    if (e.state === State.Paused || e.state === State.Stopped) {
      try {
        setPref('lastPosition', await TrackPlayer.getPosition());
        const track = await TrackPlayer.getActiveTrack();
        if (track?.id) setPref('lastTrackId', track.id);
      } catch {
      }
    }
  });
  TrackPlayer.addEventListener(Event.PlaybackActiveTrackChanged, async (e) => {
    if (e.track?.id) {
      setPref('lastTrackId', e.track.id);
      setPref('lastPosition', 0);
    }
  });
  TrackPlayer.addEventListener(Event.PlaybackQueueEnded, () => {
    setPref('lastPosition', 0);
  });
}
