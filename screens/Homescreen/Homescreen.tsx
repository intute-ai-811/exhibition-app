import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Image, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../src/ui/navigation';
import { getAllVisitors, loadDraft, VisitorDraft, getDashboardSnapshot, DashboardSnapshot } from '../../Database/visitorDB';
import { exportToCSV } from '../../utils/exportCSV';
import { colors } from '../../src/ui/theme';
import { initials, PriorityPill, StatusDot } from '../../src/ui/components';
import styles from './Homescreen.styles';
import { useERPState, signOutERP } from '../../src/erp/service';

const HomeScreen = () => {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList, 'Home'>>();
  const erp = useERPState();
  const [snapshot, setSnapshot] = useState<DashboardSnapshot>({today:0,importantToday:0,total:0,activeEvent:'',activeName:'',activeCount:0,recent:[]});
  const [draft, setDraft] = useState<VisitorDraft | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [exporting, setExporting] = useState(false);
  const exportLock = useRef(false);
  const request = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++request.current;
    setLoading(true);
    setError(false);
    try {
      const [summary, pending] = await Promise.all([getDashboardSnapshot(), loadDraft()]);
      if (id === request.current) {
        setSnapshot(summary);
        setDraft(pending);
      }
    } catch {
      if (id === request.current) setError(true);
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    void refresh();
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void refresh(); });
    return () => { ++request.current; subscription.remove(); };
  }, [refresh]));

  const exportRecords = async () => {
    if (exportLock.current) return;
    exportLock.current = true;
    setExporting(true);
    try {
      const records = await getAllVisitors();
      if (!records.length) {
        Alert.alert('No saved visitors', 'Register a visitor before exporting.');
      } else await exportToCSV(records);
    } catch {
      Alert.alert('Export failed', 'Try again.');
    } finally {
      exportLock.current = false;
      setExporting(false);
    }
  };

  const now = new Date();
  const counts = snapshot;
  const rows = snapshot.recent;
  const stats = [{ label: 'Today', value: counts.today }, { label: 'Important today', value: counts.importantToday }, { label: 'All visitors', value: counts.total }];
  const scan = () => navigation.navigate('CaptureCard');
  const manual = () => navigation.navigate('VisitorDetails');
  const visitors = () => navigation.navigate('Visitors');
  const logout = () => Alert.alert('Logout?', 'Your saved visitors and unsynced queue stay on this device. Sign in again as the same employee to continue syncing.',[
    {text:'Cancel',style:'cancel'},{text:'Logout',style:'destructive',onPress:()=>void signOutERP()},
  ]);

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
      <ScrollView contentContainerStyle={styles.scroll} refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} tintColor={colors.primary} />}>
        <View style={styles.brandRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.appName}>ExhibitionApp</Text>
            <Text style={styles.date}>{erp.account?.name} · {erp.mode==='test'?'Test mode':'Live ERP'}</Text>
            <Text style={styles.date}>{now.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}</Text>
          </View>
          <Image source={require('../../assets/intuteai_logo.png')} style={styles.logo} resizeMode="contain" accessibilityLabel="Intute AI" />
        </View>
        <View style={styles.sectionHeader}>
          <Text style={styles.heading} accessibilityRole="header">Lead dashboard</Text>
          <Pressable style={styles.logout} accessibilityRole="button" accessibilityLabel="Logout" onPress={logout}><Text style={styles.logoutText}>Logout</Text></Pressable>
        </View>
        <Pressable style={styles.draft} accessibilityRole="button" onPress={() => navigation.navigate('ERP')}>
          <View style={styles.person}>
            <Text style={styles.draftTitle}>{snapshot.activeName || 'No active exhibition'}</Text>
            <Text style={styles.detail}>{snapshot.activeEvent ? snapshot.activeCount + ' leads · Change exhibition' : 'Choose ERP exhibition'}</Text>
          </View><Text style={styles.arrow}>›</Text>
        </Pressable>
        <View style={styles.statsRow}>
          {stats.map((stat, i) => (
            <View key={stat.label} style={styles.stat}>
              <Text style={[styles.statValue, i === 1 && { color: colors.red }]}>{loading || error ? '—' : stat.value}</Text>
              <Text style={styles.statLabel}>{stat.label}</Text>
            </View>
          ))}
        </View>
        {error && <Pressable accessibilityRole="button" onPress={refresh}><Text style={styles.error}>Could not read local records. Tap to retry.</Text></Pressable>}
        {draft && <Pressable accessibilityRole="button" onPress={manual} style={styles.draft}>
          <View style={styles.person}><Text style={styles.draftTitle}>Resume unfinished visitor</Text><Text style={styles.detail} numberOfLines={1}>{draft.form.name || 'Unnamed visitor'}</Text></View>
          <Text style={styles.arrow}>›</Text>
        </Pressable>}
        <Pressable accessibilityRole="button" accessibilityLabel="Scan visiting card" onPress={scan} style={({ pressed }) => [styles.hero, pressed && { opacity: 0.88 }]}>
          <View style={styles.heroRow}>
            <View style={styles.heroText}>
              <Text style={styles.heroTitle}>Scan visiting card</Text>
              <Text style={styles.heroDescription}>Capture a card and fill contact details automatically.</Text>
            </View>
            <View style={styles.cardMark} importantForAccessibility="no-hide-descendants">
              <View style={[styles.markBar, { width: '45%' }]} />
              <View style={styles.markBar} />
              <View style={[styles.markBar, { width: '70%' }]} />
            </View>
          </View>
          <View style={styles.heroAction}><Text style={styles.heroActionText}>Open scanner</Text><Text style={styles.arrow}>→</Text></View>
        </Pressable>
        <View style={styles.quickRow}>
          <Pressable style={({ pressed }) => [styles.quick, pressed && { opacity: 0.7 }]} accessibilityRole="button" accessibilityLabel="Manual entry" onPress={manual}>
            <Text style={styles.quickTitle}>Manual entry</Text><Text style={styles.quickSub}>Add visitor without a card</Text>
          </Pressable>
          <Pressable style={({ pressed }) => [styles.quick, pressed && { opacity: 0.7 }]} accessibilityRole="button" onPress={visitors}>
            <Text style={styles.quickTitle}>All visitors</Text><Text style={styles.quickSub}>Search saved leads</Text>
          </Pressable>
        </View>
        <Pressable style={styles.quick} accessibilityRole="button" onPress={() => navigation.navigate('ERP')}><Text style={styles.quickTitle}>ERP & sync</Text><Text style={styles.quickSub}>{erp.signedIn ? erp.queue.filter(q => q.state === 'pending').length + ' pending · ' + erp.queue.filter(q => q.state === 'failed').length + ' failed' : 'Employee sign-in'}</Text></Pressable>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle} accessibilityRole="header">Recent visitors</Text>
          <Pressable accessibilityRole="button" onPress={visitors}><Text style={styles.link}>View all ›</Text></Pressable>
        </View>
        <View style={styles.panel}>
          {loading && !rows.length ? <ActivityIndicator color={colors.primary} style={{ padding: 20 }} /> :
            error ? <Text style={styles.empty}>Records unavailable until local storage reconnects.</Text> :
            !rows.length ? <Text style={styles.empty}>No visitors yet. Scan a visiting card or enter details manually to get started.</Text> :
              rows.slice(0, 3).map((row, i) => (
                <View key={row.id} style={[styles.recentRow, i > 0 && styles.recentBorder]}>
                  <View style={styles.avatar}><Text style={styles.avatarText}>{initials(row.name)}</Text></View>
                  <View style={styles.person}>
                    <Text style={styles.name} numberOfLines={1}>{row.name || 'Unnamed visitor'}</Text>
                    <Text style={styles.detail} numberOfLines={1}>{row.company || row.email || row.whatsapp || 'No company'}</Text>
                  </View>
                  <PriorityPill priority={row.leadImportance} />
                </View>
              ))}
        </View>
      </ScrollView>
      <View style={styles.footer}>
        <StatusDot label={error ? 'Local storage unavailable' : loading ? 'Checking local storage…' : 'Offline storage ready'} warning={error || loading} />
        <Pressable accessibilityRole="button" disabled={exporting} onPress={exportRecords} style={{ opacity: exporting ? 0.5 : 1 }}>
          <Text style={styles.footerLink}>{exporting ? 'Preparing…' : 'Export CSV'}</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
};
export default HomeScreen;
