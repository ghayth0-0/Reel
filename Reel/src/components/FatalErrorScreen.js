import { SafeAreaView, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

const listeners = new Set();
let lastError = null;

export function reportFatalError(error) {
  lastError = error instanceof Error ? error : new Error(String(error));
  for (const listener of listeners) {
    try {
      listener(lastError);
    } catch {
    }
  }
}

export function getLastFatalError() {
  return lastError;
}

export function subscribeFatalErrors(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export default function FatalErrorScreen({ error, onRetry }) {
  const message = error?.message || String(error || 'Unknown error');
  const stack = error?.stack || '';

  return (
    <SafeAreaView style={styles.root}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>Reel hit an error</Text>
        <Text style={styles.subtitle}>This screen keeps the app open so you can read the problem.</Text>
        <View style={styles.box}>
          <Text style={styles.label}>MESSAGE</Text>
          <Text selectable style={styles.message}>{message}</Text>
          {stack ? (
            <>
              <Text style={styles.label}>STACK</Text>
              <Text selectable style={styles.stack}>{stack}</Text>
            </>
          ) : null}
        </View>
        <TouchableOpacity style={styles.button} onPress={onRetry}>
          <Text style={styles.buttonText}>Try again</Text>
        </TouchableOpacity>
        <Text style={styles.note}>Tip: long-press the message to select and copy it.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#120d27' },
  content: { padding: 20, paddingTop: 40 },
  title: { color: '#ff4fa3', fontSize: 24, fontWeight: '800', marginBottom: 8 },
  subtitle: { color: '#a79dcc', fontSize: 14, marginBottom: 20 },
  box: {
    backgroundColor: '#211946',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#3a2c70',
    padding: 14,
    marginBottom: 20,
  },
  label: { color: '#8b5cff', fontSize: 11, fontWeight: '800', marginTop: 10, marginBottom: 4 },
  message: { color: '#f4f0ff', fontSize: 15, fontWeight: '700' },
  stack: { color: '#a79dcc', fontSize: 11, lineHeight: 16 },
  button: {
    backgroundColor: '#8b5cff',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: 14,
  },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '800' },
  note: { color: '#a79dcc', fontSize: 12 },
});
