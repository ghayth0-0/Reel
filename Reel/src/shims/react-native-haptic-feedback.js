const Haptics = { trigger: () => { try { navigator.vibrate?.(10); } catch {} } };
export default Haptics;