import React, { useCallback, useRef, useState } from 'react';
import { Alert, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { createExhibition, Exhibition, getActiveExhibition, getExhibitionReports, getExhibitions, setActiveExhibition, ExhibitionReport } from '../../Database/visitorDB';
import { ActionButton, StatusDot } from '../../src/ui/components';
import { colors } from '../../src/ui/theme';
import styles from '../VisitorDetails/VisitorDetails.styles';

export default function Exhibitions() {
  const [events, setEvents] = useState<Exhibition[]>([]);
  const [records, setRecords] = useState<ExhibitionReport[]>([]);
  const [active, setActive] = useState('');
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const lock = useRef(false);
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++generation.current;
    setLoading(true); setError(false);
    try {
      const [list, selected, visitors] = await Promise.all([getExhibitions(), getActiveExhibition(), getExhibitionReports()]);
      if (id === generation.current) { setEvents(list); setActive(selected); setRecords(visitors); }
    } catch { if (id === generation.current) setError(true); }
    finally { if (id === generation.current) setLoading(false); }
  }, []);
  useFocusEffect(useCallback(() => { void refresh(); return () => { ++generation.current; }; }, [refresh]));
  const create = async () => {
    if (lock.current) return;
    if (!name.trim()) { Alert.alert('Exhibition name required', 'Enter an exhibition name.'); return; }
    if (events.some(e => e.name.toLowerCase() === name.trim().toLowerCase() && (e.location || '').toLowerCase() === location.trim().toLowerCase())) {
      Alert.alert('Exhibition already exists', 'Select the existing exhibition or use a different name/location.'); return;
    }
    lock.current = true; setBusy(true);
    try { await createExhibition(name, location); setName(''); setLocation(''); await refresh(); }
    catch { Alert.alert('Unable to create exhibition', 'Try again.'); }
    finally { lock.current = false; setBusy(false); }
  };
  const activate = async (id: string) => {
    if (lock.current) return;
    lock.current = true; setBusy(true);
    try { await setActiveExhibition(id); await refresh(); }
    catch { Alert.alert('Unable to switch exhibition'); }
    finally { lock.current = false; setBusy(false); }
  };
  return <SafeAreaView style={styles.screen} edges={['bottom','left','right']}>
    <ScrollView contentContainerStyle={styles.container} refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} />} keyboardShouldPersistTaps="handled">
      <Text style={styles.title}>Exhibitions</Text>
      <Text style={styles.subtitle}>New registrations use the active exhibition. Existing drafts and saved leads keep their own assignment.</Text>
      {error && <ActionButton label="Retry loading exhibitions" onPress={refresh} secondary />}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Create exhibition</Text>
        <Text style={styles.fieldLabel}>Exhibition name</Text>
        <TextInput accessibilityLabel="Exhibition name" style={styles.input} value={name} onChangeText={setName} placeholder="e.g. Auto Expo 2027" placeholderTextColor={colors.muted} maxLength={100} />
        <Text style={styles.fieldLabel}>Location (optional)</Text>
        <TextInput accessibilityLabel="Exhibition location" style={styles.input} value={location} onChangeText={setLocation} placeholder="Venue or city" placeholderTextColor={colors.muted} maxLength={100} />
        <ActionButton label="Create and activate" onPress={create} busy={busy} disabled={loading || error || !name.trim()} />
      </View>
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Unassigned</Text>
        <Text style={styles.subtitle}>{records.find(r => !r.exhibitionId)?.total || 0} visitors</Text>
        {!active ? <StatusDot label="Currently active" /> : <ActionButton label="Use no exhibition" onPress={() => void activate('')} disabled={busy || loading} secondary />}
      </View>
      {events.map(event => {
        const leads = records.find(record => record.exhibitionId === event.id);
        return <View style={styles.card} key={event.id}>
          <Text style={styles.sectionTitle}>{event.name}</Text>
          {!!event.location && <Text style={styles.subtitle}>{event.location}</Text>}
          <Text style={styles.subtitle}>{leads?.total || 0} visitors · {leads?.important || 0} important</Text>
          <Text style={styles.sectionHint}>Compage: {leads?.compage || 0} · Intute AI: {leads?.intute || 0}</Text>
          {active === event.id ? <StatusDot label="Currently active" /> : <ActionButton label="Activate exhibition" secondary disabled={busy || loading} onPress={() => void activate(event.id)} />}
        </View>;
      })}
    </ScrollView>
  </SafeAreaView>;
}
