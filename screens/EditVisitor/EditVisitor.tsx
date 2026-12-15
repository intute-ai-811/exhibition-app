import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, usePreventRemove, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../src/ui/navigation';
import { Exhibition, VisitorForm, emptyForm, getVisitor, getExhibitions, recordForm, findDuplicateVisitor, updateVisitor } from '../../Database/visitorDB';
import { validateVisitor } from '../../Logic/visitorValidation';
import { ActionButton, ChoiceRow } from '../../src/ui/components';
import { colors } from '../../src/ui/theme';
import styles from '../VisitorDetails/VisitorDetails.styles';
import { testVisitorIssue } from '../../src/erp/testPolicy';
import { notifyERPChanged } from '../../src/erp/service';

const categories = ['Vendor','Partner','Investor','OEM/Fleet Manager','Dealer','Supplier','Consultant','Others'];
const priority = [{ value: '', label: 'Unrated' }, { value: 'Important', label: 'Important' }, { value: 'Average', label: 'Average' }, { value: 'Not Important', label: 'Low' }];
const fields: { key: keyof VisitorForm; label: string; keyboard?: 'phone-pad' | 'email-address' | 'url' }[] = [
  { key: 'name', label: 'Full name *' }, { key: 'whatsapp', label: 'Mobile / WhatsApp', keyboard: 'phone-pad' },
  { key: 'email', label: 'Email', keyboard: 'email-address' }, { key: 'company', label: 'Company' },
  { key: 'designation', label: 'Designation' }, { key: 'secondaryPhone', label: 'Alternate phone', keyboard: 'phone-pad' },
  { key: 'secondaryEmail', label: 'Alternate email', keyboard: 'email-address' },
  { key: 'companyWebsite', label: 'Company website', keyboard: 'url' }, { key: 'personalWebsite', label: 'Other website', keyboard: 'url' },
];

export default function EditVisitor() {
  const { params } = useRoute<RouteProp<RootStackParamList, 'EditVisitor'>>();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList, 'EditVisitor'>>();
  const [erpBound, setERPBound] = useState(false);
  const [isTest, setIsTest] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [events, setEvents] = useState<Exhibition[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [dirty, setDirty] = useState(false);
  const lock = useRef(false);
  const alive = useRef(true);

  const load = async () => {
    setLoading(true); setError(false);
    try {
      const [record, exhibitions] = await Promise.all([getVisitor(params.id), getExhibitions()]);
      if (!record) throw new Error('Missing record');
      if (alive.current) { setForm(recordForm(record)); setERPBound(!!record.erpState); setIsTest(!!record.erpState && record.erpMode!=='live'); setEvents(exhibitions); setDirty(false); }
    } catch { if (alive.current) setError(true); }
    finally { if (alive.current) setLoading(false); }
  };
  useEffect(() => { alive.current = true; void load(); return () => { alive.current = false; }; /* mount */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  usePreventRemove(dirty || saving, ({ data }) => {
    if (saving) { Alert.alert('Saving visitor', 'Please wait.'); return; }
    Alert.alert('Discard unsaved changes?', 'Your previous saved record will remain unchanged.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => navigation.dispatch(data.action) },
    ]);
  });
  useEffect(() => {
    if (done && !saving && !dirty) navigation.goBack();
  }, [done, saving, dirty, navigation]);

  const change = (key: keyof VisitorForm, value: string) => {
    if (lock.current) return;
    setForm(previous => ({ ...previous, [key]: value }));
    setDirty(true);
  };
  const save = async () => {
    if (lock.current) return;
    const cleaned = Object.fromEntries(Object.entries(form).map(([key, value]) => [key, value.trim()])) as VisitorForm;
    const validation = validateVisitor(cleaned);
    if (validation) { Alert.alert('Check visitor details', validation); return; }
    if (isTest) {
      const issue = testVisitorIssue(cleaned);
      if (issue) { Alert.alert('Fictional test data required',issue); return; }
    }
    lock.current = true; setSaving(true);
    try {
      const duplicate = await findDuplicateVisitor(cleaned, params.id);
      if (duplicate) {
        const confirmed = await new Promise<boolean>(resolve => Alert.alert('Possible duplicate', `Another visitor (${duplicate.name || 'unnamed'}) has the same contact. Save these changes anyway?`, [
          { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
          { text: 'Save anyway', onPress: () => resolve(true) },
        ], { cancelable: true, onDismiss: () => resolve(false) }));
        if (!confirmed) return;
      }
      if (isTest) {
        const confirmed = await new Promise<boolean>(resolve => Alert.alert('Update fictional test visitor?', 'Confirm the updated details and notes contain no real visitor information.', [
          {text:'Cancel',style:'cancel',onPress:()=>resolve(false)},
          {text:'Confirm test data',onPress:()=>resolve(true)},
        ],{cancelable:true,onDismiss:()=>resolve(false)}));
        if (!confirmed) return;
      }
      await updateVisitor(params.id, cleaned);
      notifyERPChanged();
      setDirty(false); setDone(true);
    } catch { Alert.alert('Unable to update', 'Your existing record is unchanged. Retry.'); }
    finally { lock.current = false; if (alive.current) setSaving(false); }
  };
  if (loading || error) return <View style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 14 }}>
    {loading ? <ActivityIndicator color={colors.primary} /> : <><Text style={styles.subtitle}>Visitor unavailable.</Text><ActionButton label="Retry" onPress={load} /></>}
  </View>;
  const options = (key: keyof VisitorForm, values: string[]) => <ChoiceRow
    options={[{ label: 'Unassigned', value: '' }, ...values.map(value => ({ value, label: value }))]}
    value={form[key]} onChange={value => change(key, value)} />;
  return <SafeAreaView style={styles.screen} edges={['bottom','left','right']}>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>{form.name || 'Edit visitor'}</Text>
        <View style={styles.card}>
          {fields.map(field => <View key={field.key}><Text style={styles.fieldLabel}>{field.label}</Text>
            <TextInput accessibilityLabel={field.label} style={styles.input} value={form[field.key]} editable={!saving}
              keyboardType={field.keyboard || 'default'} autoCapitalize={field.keyboard ? 'none' : 'words'} onChangeText={value => change(field.key, value)} />
          </View>)}
        </View>
        <View style={styles.card} pointerEvents={saving ? 'none' : 'auto'}>
          <Text style={styles.sectionTitle}>Exhibition & lead details</Text>
          {erpBound ? <Text style={styles.subtitle}>ERP exhibition, company and category are locked to the original registration.</Text> : <ChoiceRow options={[{ value: '', label: 'Unassigned' }, ...events.map(event => ({ value: event.id, label: event.name }))]} value={form.exhibitionId} onChange={value => change('exhibitionId', value)} />}
          <Text style={styles.fieldLabel}>Priority</Text><ChoiceRow options={priority} value={form.leadImportance} onChange={value => change('leadImportance', value)} />
          <Text style={styles.fieldLabel}>Category</Text>{erpBound ? <Text style={styles.subtitle}>{form.visitorCategory || 'Unassigned'}</Text> : options('visitorCategory', categories)}
          <Text style={styles.fieldLabel}>Client</Text>{erpBound ? <Text style={styles.subtitle}>{form.clientType}</Text> : options('clientType', ['Compage','Intute AI'])}
          <Text style={styles.fieldLabel}>Notes</Text><TextInput accessibilityLabel="Notes" editable={!saving} style={[styles.input, styles.commentsInput]} multiline value={form.comments} onChangeText={value => change('comments', value)} />
        </View>
      </ScrollView>
      <View style={styles.footer}><ActionButton label="Save changes" onPress={save} disabled={!dirty} busy={saving} /></View>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}
