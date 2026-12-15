import React from 'react';
import { ScrollView, View, Text, StyleSheet, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ActionButton, ChoiceRow, StatusDot } from '../../src/ui/components';
import { colors } from '../../src/ui/theme';
import { ERP_TEST_EXHIBITION, ERP_TEST_EXHIBITION_ID } from '../../src/erp/config';
import { ERPModeSelector } from '../Login/Login';
import { useERPState, signOutERP, chooseERPExhibition, runERP, retryFailedERP } from '../../src/erp/service';

export default function ERP() {
  const state = useERPState();
  const counts = { pending: 0, synced: 0, failed: 0 };
  state.queue.forEach(row => counts[row.state]++);
  return <SafeAreaView style={styles.screen} edges={['bottom','left','right']}>
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>ERP connection</Text>
        <View style={styles.warning}>
          <StatusDot warning={state.mode==='test'} label={state.mode==='test'?'Test mode':'Live ERP'} />
          <Text style={styles.text}>{state.mode==='test'?'Fictional test records only · '+ERP_TEST_EXHIBITION+' (ID '+ERP_TEST_EXHIBITION_ID+')':'New visitor records sync to the selected ERP exhibition.'}</Text>
        </View>
          <View style={styles.card}>
            <Text style={styles.heading}>{state.account?.name}</Text>
            <Text style={styles.text}>{state.account?.company === 'compage' ? 'Compage' : 'Intute AI'} · Employee #{state.account?.userId}</Text>
            <ActionButton secondary label="Logout / switch account" onPress={() => void signOutERP()} />
          </View>
          <View style={styles.card}>
            <ERPModeSelector/>
            <Text style={styles.heading}>Registration exhibition</Text>
            <Text style={styles.text}>{state.registration?.exhibition.name || 'Choose your ERP exhibition.'}</Text>
            <View pointerEvents={state.busy ? 'none' : 'auto'}>
              <ChoiceRow value={String(state.registration?.exhibition.id ?? '')} options={(state.reference?.exhibitions || []).map(e => ({ value: String(e.id), label: e.name }))} onChange={value => void chooseERPExhibition(Number(value))}/>
            </View>
          </View>
        <View style={styles.card}>
          <Text style={styles.heading}>Synchronization</Text>
          <View style={styles.stats}>{(['pending','synced','failed'] as const).map(key => <View key={key} style={styles.stat}>
            <Text style={[styles.number, key === 'failed' && counts.failed > 0 && {color: colors.red}]}>{state.signedIn ? counts[key] : '—'}</Text><Text style={styles.text}>{key === 'pending' ? 'Pending' : key === 'synced' ? 'Synced' : 'Failed'}</Text>
          </View>)}</View>
          <Text style={styles.text}>Queued visitors and photo progress are preserved on the device. Sync resumes in the foreground when the ERP is reachable.</Text>
          <ActionButton label="Sync now" busy={state.busy} disabled={!state.signedIn} onPress={() => void runERP(true)} />
          {counts.failed > 0 && <ActionButton label="Retry failed visitors" secondary disabled={state.busy} onPress={() => void retryFailedERP()} />}
          {state.queue.filter(q => q.state === 'failed').slice(0,10).map(q => <Text key={q.recordKey} style={styles.text}>Visitor {q.recordKey.slice(0,8)} · {q.error}</Text>)}
        </View>
        {!!state.message && <Text accessibilityLiveRegion="polite" style={styles.text}>{state.message}</Text>}
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  screen:{flex:1,backgroundColor:colors.background}, content:{padding:20,gap:16,width:'100%',maxWidth:680,alignSelf:'center'},
  title:{fontSize:26,fontWeight:'800',color:colors.ink}, heading:{fontSize:18,fontWeight:'700',color:colors.ink},
  text:{fontSize:14,color:colors.muted,lineHeight:20}, label:{fontSize:14,fontWeight:'600',color:colors.ink},
  card:{backgroundColor:colors.surface,borderColor:colors.border,borderWidth:1,borderRadius:16,padding:16,gap:12},
  warning:{backgroundColor:'#FFF5DB',borderRadius:12,padding:14,gap:8},
  input:{borderColor:colors.border,borderWidth:1,borderRadius:10,padding:12,minHeight:48,color:colors.ink},
  stats:{flexDirection:'row',gap:8},stat:{flex:1,backgroundColor:colors.background,borderRadius:10,padding:10},number:{fontSize:24,fontWeight:'800',color:colors.ink},
});
