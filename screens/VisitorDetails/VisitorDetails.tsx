import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, ScrollView,
  ActivityIndicator, Alert, Linking, Image, Keyboard, KeyboardAvoidingView, Platform, Pressable,
} from 'react-native';
import { CommonActions, useIsFocused, useNavigation, usePreventRemove, useRoute } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ActionButton, StatusDot, ChoiceRow } from '../../src/ui/components';
import { colors, priorityTone } from '../../src/ui/theme';
import type { RootStackParamList } from '../../src/ui/navigation';
import type { RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Camera, useCameraDevice } from 'react-native-vision-camera';
import styles from './VisitorDetails.styles';
import type { ERPRegistration } from '../../src/erp/types';
import { registrationForNewDraft, notifyERPChanged, lookupERPVisitor } from '../../src/erp/service';
import { ERP_TEST_ENABLED } from '../../src/erp/config';
import { testVisitorIssue } from '../../src/erp/testPolicy';
import { buildVisitorPayload } from '../../src/erp/contract';
import {
  insertVisitor, findDuplicateVisitor, saveDraft, loadDraft,
  clearDraft, getLocalERPLead, VisitorDraft, VisitorForm, emptyForm, getExhibitions, getActiveExhibition, Exhibition,
} from '../../Database/visitorDB';
import type { ReviewField } from '../../Logic/Extraction';
import { validateVisitor } from '../../Logic/visitorValidation';
import { useAppActive } from '../../utils/useAppActive';
import { removeFile, storeSelfie, removeManagedPhotos, photoUri } from '../../utils/visitorFiles';

const emptyDraft = (exhibitionId = '', erp?: ERPRegistration | null): VisitorDraft => ({
  form: { ...emptyForm(), exhibitionId: erp?.localExhibitionId || exhibitionId,
    ...(erp ? { clientType: erp.account.company === 'compage' ? 'Compage' : 'Intute AI', leadImportance: 'Average' } : {}) },
  selfiePath: null, cardPhotos: [], rawOcr: '', reviewFields: [],
  ...(erp ? { erp: { ...erp, categoryId: null } } : {}),
});

const hasExtraContacts = (draft: VisitorDraft) => Boolean(
  draft.form.secondaryEmail || draft.form.secondaryPhone || draft.form.companyWebsite || draft.form.personalWebsite
);

const visitorCategories = [
  'Vendor', 'Partner', 'Investor', 'OEM/Fleet Manager', 'Dealer',
  'Supplier', 'Consultant', 'Others',
];
const leadOptions = ['Important', 'Average', 'Not Important'];
const clientOptions = ['Compage', 'Intute AI'];

const VisitorDetails = () => {
  const route = useRoute<RouteProp<RootStackParamList, 'VisitorDetails'>>();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList, 'VisitorDetails'>>();
  const cameraRef = useRef<Camera>(null);
  const device = useCameraDevice('front');
  const focused = useIsFocused();
  const appActive = useAppActive();
  const current = useRef<VisitorDraft>(emptyDraft());
  const [draft, setDraft] = useState<VisitorDraft>(current.current);
  const { form, selfiePath } = draft;
  const [loading, setLoading] = useState(true);
  const [initError, setInitError] = useState(false);
  const [conflict, setConflict] = useState<{ previous: VisitorDraft; scanned: VisitorDraft } | null>(null);
  const [draftStatus, setDraftStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [showCamera, setShowCamera] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showAdditional, setShowAdditional] = useState(false);
  const [showExtraContacts, setShowExtraContacts] = useState(false);
  const [exhibitions, setExhibitions] = useState<Exhibition[]>([]);
  const activeEvent = useRef('');
  const activeERP = useRef<ERPRegistration | null>(null);
  const unclaimedPhotos = useRef<string[]>(route.params?.cardPhotos || []);
  const [savedNotice, setSavedNotice] = useState(false);
  const [scanNext, setScanNext] = useState(false);
  const [saveIntent, setSaveIntent] = useState<'save' | 'scan'>('save');
  const busy = useRef(false);
  const captureBusy = useRef(false);
  const mounted = useRef(true);
  const revision = useRef(0);
  const initialParams = useRef(route.params);

  usePreventRemove((loading && unclaimedPhotos.current.length > 0) || saving || capturing || draftStatus === 'saving' || draftStatus === 'error', ({ data }) => {
    if (draftStatus === 'error' && !saving && !capturing) {
      Alert.alert('Draft not saved', 'If you leave, your latest edits may be lost.', [
        { text: 'Stay', style: 'cancel' },
        { text: 'Leave anyway', style: 'destructive', onPress: () => navigation.dispatch(data.action) },
      ]);
      return;
    }
    Alert.alert('Please wait', 'The current operation must finish before leaving.');
  });

  // Wait for the transaction and the navigation removal guard to settle.
  useEffect(() => {
    if (scanNext && !saving && draftStatus === 'idle') {
      setScanNext(false);
      navigation.dispatch(CommonActions.reset({
        index: 1, routes: [{ name: 'Home' }, { name: 'CaptureCard' }],
      }));
    }
  }, [scanNext, saving, draftStatus, navigation]);

  const setCurrent = (next: VisitorDraft) => {
    current.current = next;
    if (mounted.current) setDraft(next);
  };

  const persistDraft = async (next: VisitorDraft) => {
    const version = ++revision.current;
    setCurrent(next);
    if (mounted.current) {
      setDraftStatus('saving');
      setSavedNotice(false);
    }
    try {
      await saveDraft(next);
      unclaimedPhotos.current = unclaimedPhotos.current.filter(path => !next.cardPhotos.includes(path));
      if (mounted.current && version === revision.current) setDraftStatus('saved');
      return true;
    } catch {
      if (mounted.current && version === revision.current) setDraftStatus('error');
      return false;
    }
  };

  const initialize = async () => {
    setLoading(true);
    setInitError(false);
    try {
      const [previous, events, active, erp] = await Promise.all([loadDraft(), getExhibitions(), getActiveExhibition(), registrationForNewDraft()]);
      if (!mounted.current) return;
      setExhibitions(events);
      activeEvent.current = active; activeERP.current = erp;
      const ocr = initialParams.current?.ocrData;
      if (ocr) {
        const scanned = emptyDraft(active, erp);
        scanned.cardPhotos = initialParams.current?.cardPhotos || [];
        scanned.form = {
          ...scanned.form,
          name: ocr.name || '', designation: ocr.designation || '',
          email: ocr.email_primary || '', company: ocr.company_name || '',
          whatsapp: ocr.phone_primary || '',
          secondaryEmail: ocr.email_secondary || '', secondaryPhone: ocr.phone_secondary || '',
          companyWebsite: ocr.company_website || '', personalWebsite: ocr.personal_website || '',
        };
        scanned.rawOcr = initialParams.current?.rawOcr || '';
        scanned.reviewFields = ocr.review_fields || [];
        if (previous) setConflict({ previous, scanned });
        else {
          setShowExtraContacts(hasExtraContacts(scanned));
          await persistDraft(scanned);
        }
      } else if (previous) {
        setCurrent(previous);
        setShowExtraContacts(hasExtraContacts(previous));
        setShowAdditional(Boolean(previous.form.comments || previous.selfiePath));
        setDraftStatus('saved');
      } else setCurrent(emptyDraft(active, erp));
    } catch {
      if (mounted.current) setInitError(true);
    } finally {
      if (mounted.current) setLoading(false);
    }
  };

  useEffect(() => {
    mounted.current = true;
    void initialize();
    return () => { mounted.current = false; void removeManagedPhotos(unclaimedPhotos.current); };
    // The entry parameters belong to this registration session only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const resolveConflict = async (resume: boolean) => {
    if (!conflict || busy.current) return;
    busy.current = true;
    setLoading(true);
    if (resume) {
      await removeManagedPhotos(unclaimedPhotos.current);
      unclaimedPhotos.current = [];
      setCurrent(conflict.previous);
      setShowExtraContacts(hasExtraContacts(conflict.previous));
      setShowAdditional(Boolean(conflict.previous.form.comments || conflict.previous.selfiePath));
      setDraftStatus('saved');
      setConflict(null);
    } else {
      const ok = await persistDraft(conflict.scanned);
      if (ok) {
        await removeManagedPhotos([conflict.previous.selfiePath, ...conflict.previous.cardPhotos]);
        setShowExtraContacts(hasExtraContacts(conflict.scanned));
        setConflict(null);
      } else {
        setCurrent(conflict.previous);
        Alert.alert('Draft not replaced', 'Your previous draft is still saved. Retry or resume it.');
      }
    }
    busy.current = false;
    if (mounted.current) setLoading(false);
  };

  const handleChange = (key: keyof VisitorForm, value: string) => {
    if (busy.current || captureBusy.current) return;
    const nextForm = { ...current.current.form, [key]: value };
    const reviewFields = current.current.reviewFields.filter(field => {
      if (field === 'name' && key === 'name') return !value.trim();
      if (field === 'company_name' && key === 'company') return !value.trim();
      if (field === 'contact' && ['email', 'whatsapp', 'secondaryEmail', 'secondaryPhone'].includes(key)) return !value.trim();
      return true;
    });
    void persistDraft({ ...current.current, form: nextForm, reviewFields });
  };

  const openCamera = async () => {
    if (busy.current || captureBusy.current) return;
    if (!device) {
      Alert.alert('Camera unavailable', 'This device has no front camera. You can continue without a selfie.');
      return;
    }
    try {
      const permission = await Camera.requestCameraPermission();
      if (!mounted.current) return;
      if (permission === 'granted') setShowCamera(true);
      else Alert.alert('Camera permission required', 'Enable access in Settings or continue without a selfie.', [
        { text: 'Skip', style: 'cancel' },
        { text: 'Open settings', onPress: () => Linking.openSettings().catch(() => Alert.alert('Settings unavailable')) },
      ]);
    } catch {
      Alert.alert('Camera unavailable', 'Please try again or continue without a selfie.');
    }
  };

  const captureSelfie = async () => {
    if (!cameraRef.current || captureBusy.current || !focused || !appActive) return;
    captureBusy.current = true;
    setCapturing(true);
    let temporary: string | null = null;
    try {
      const photo = await cameraRef.current.takePhoto();
      temporary = photo.path;
      const path = await storeSelfie(photo.path);
      const oldPath = current.current.selfiePath;
      const ok = await persistDraft({ ...current.current, selfiePath: path });
      if (ok) await removeFile(oldPath);
      if (mounted.current) setShowCamera(false);
    } catch {
      Alert.alert('Selfie not captured', 'Please retry or continue without a selfie.');
    } finally {
      await removeFile(temporary);
      captureBusy.current = false;
      if (mounted.current) setCapturing(false);
    }
  };

  const confirmDuplicate = (name: string): Promise<boolean> => new Promise(resolve => {
    Alert.alert('Possible duplicate', `A visitor named ${name || 'Unknown'} has the same phone or email. Save a separate record?`, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: 'Save anyway', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });

  const handleSubmit = async (nextScan = false) => {
    if (busy.current || captureBusy.current) return;
    Keyboard.dismiss();
    const snapshot = current.current;
    const cleaned = Object.fromEntries(Object.entries(snapshot.form).map(([key, value]) => [key, value.trim()])) as VisitorForm;
    const validation = validateVisitor(cleaned);
    if (validation) {
      Alert.alert('Check visitor details', validation);
      return;
    }
    busy.current = true;
    setSaveIntent(nextScan ? 'scan' : 'save');
    setSaving(true);
    try {
      const duplicate = await findDuplicateVisitor(cleaned);
      if (duplicate && !(await confirmDuplicate(duplicate.name))) return;
      const data = { ...cleaned, selfiePath: snapshot.selfiePath, cardPhotos: snapshot.cardPhotos, raw_ocr: snapshot.rawOcr };
      if (snapshot.erp) {
        if (!ERP_TEST_ENABLED) { Alert.alert('ERP disabled', 'Choose local-only registration to save this draft.'); return; }
        const active = await registrationForNewDraft();
        if (!active || active.account.userId !== snapshot.erp.account.userId || active.account.company !== snapshot.erp.account.company || (active.mode || 'test') !== (snapshot.erp.mode || 'test')) {
          Alert.alert('ERP account mismatch', 'Sign in as the original employee, or explicitly save this draft locally only.'); return;
        }
        if ((snapshot.erp.mode || 'test') === 'test') {
        const issue = testVisitorIssue(cleaned);
        if (issue) { Alert.alert('Fictional test data required', issue); return; }
        const confirmed = await new Promise<boolean>(resolve => Alert.alert('Upload fictional test visitor?', 'This writes to Rahul’s live ERP test exhibition. Confirm that all details, OCR text and attached photos are fictional and contain no real visitor information.', [
          {text:'Cancel',style:'cancel',onPress:()=>resolve(false)},
          {text:'Confirm test data',onPress:()=>resolve(true)},
        ],{cancelable:true,onDismiss:()=>resolve(false)}));
        if (!confirmed) return;
        }
        try {
          buildVisitorPayload({ ...data, id: 0, recordKey: '00000000000000000000000000000000', createdAt: new Date().toISOString(), updatedAt: '', exhibitionName: snapshot.erp.exhibition.name }, { exhibitionId: snapshot.erp.exhibition.id, categoryId: snapshot.erp.categoryId });
        } catch (error) { Alert.alert('Check ERP details', error instanceof Error ? error.message : 'Invalid details'); return; }
        // Online duplicate check is read-only; network failure leaves the
        // offline-first save available. Never silently update a remote lead.
        const matches = await lookupERPVisitor(cleaned.email,cleaned.whatsapp);
        if (matches.length) {
          const match = matches[0];
          const local = await getLocalERPLead(match.erp_lead_id);
          const choice = await new Promise<string>(resolve=>Alert.alert('Possible ERP duplicate',
            (match.name || 'A visitor') + ' already exists in ERP. '+(local?'Open the saved lead to edit it, or save a separate registration.':'Save a separate visit or cancel to review the existing ERP lead.'),[
              {text:'Cancel',style:'cancel',onPress:()=>resolve('cancel')},
              ...(local?[{text:'Edit existing',onPress:()=>resolve('edit')}]:[]),
              {text:'Save separate',onPress:()=>resolve('save')},
            ],{cancelable:true,onDismiss:()=>resolve('cancel')}));
          if (choice==='edit' && local) { navigation.navigate('EditVisitor',{id:local.id}); return; }
          if (choice!=='save') return;
        }
        await insertVisitor(data, snapshot.erp);
        notifyERPChanged();
      } else await insertVisitor(data);
      unclaimedPhotos.current = [];
      ++revision.current;
      setCurrent(emptyDraft(activeEvent.current, activeERP.current));
      setDraftStatus('idle');
      setShowAdditional(false);
      setShowExtraContacts(false);
      setSavedNotice(true);
      if (nextScan) setScanNext(true);
    } catch {
      Alert.alert('Unable to save visitor', 'Your details remain on this screen. Please retry.');
    } finally {
      busy.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const discardCurrentDraft = () => {
    if (busy.current) return;
    Alert.alert('Discard draft?', 'Unsaved visitor information will be removed from this device.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: async () => {
        if (busy.current) return;
        busy.current = true;
        setSaving(true);
        try {
          await clearDraft();
          ++revision.current;
          await removeManagedPhotos([current.current.selfiePath, ...current.current.cardPhotos]);
          unclaimedPhotos.current = [];
          setCurrent(emptyDraft(activeEvent.current, activeERP.current));
          setDraftStatus('idle');
          setShowAdditional(false);
          setShowExtraContacts(false);
          setSavedNotice(false);
        } catch {
          Alert.alert('Unable to discard draft', 'Please try again.');
        } finally {
          busy.current = false;
          if (mounted.current) setSaving(false);
        }
      } },
    ]);
  };

  if (loading || initError || conflict) {
    return (
      <View style={{ flex: 1, padding: 24, justifyContent: 'center', gap: 16 }}>
        {loading ? <><ActivityIndicator /><Text style={{ textAlign: 'center' }}>Opening local records…</Text></> : initError ? <>
          <Text style={{ color: '#B91C1C' }}>Unable to open local storage. Your existing records have not been changed.</Text>
          <TouchableOpacity style={styles.submitButton} onPress={initialize}><Text style={styles.submitText}>Retry</Text></TouchableOpacity>
        </> : <>
          <Text style={styles.title}>Unfinished visitor</Text>
          <Text style={{ color: '#334155' }}>An existing draft for {conflict?.previous.form.name || 'an unnamed visitor'} is saved. Resume it or replace it with the newly scanned card.</Text>
          <TouchableOpacity style={styles.submitButton} onPress={() => resolveConflict(true)}><Text style={styles.submitText}>Resume existing draft</Text></TouchableOpacity>
          <TouchableOpacity style={styles.submitButton} onPress={() => resolveConflict(false)}><Text style={styles.submitText}>Replace with new scan</Text></TouchableOpacity>
        </>}
      </View>
    );
  }

  if (showCamera && device) {
    return (
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        <Camera ref={cameraRef} style={{ flex: 1 }} device={device} isActive={focused && appActive} photo
          onError={() => {
            setShowCamera(false);
            Alert.alert('Camera unavailable', 'You can continue without a selfie.');
          }}
        />
        <TouchableOpacity disabled={capturing} onPress={captureSelfie} style={{
          position: 'absolute', bottom: 40, alignSelf: 'center', width: 70, height: 70,
          borderRadius: 35, backgroundColor: '#fff', justifyContent: 'center', alignItems: 'center',
        }}>{capturing ? <ActivityIndicator color="#2563EB" /> : null}</TouchableOpacity>
        <TouchableOpacity disabled={capturing} onPress={() => setShowCamera(false)} style={{ position: 'absolute', top: 24, right: 24, padding: 10, backgroundColor: '#222', borderRadius: 8 }}>
          <Text style={{ color: '#fff' }}>Cancel</Text>
        </TouchableOpacity>
      </View>
    );
  }

  type InputField = { key: keyof VisitorForm; label: string; placeholder: string; keyboard?: 'phone-pad' | 'email-address' | 'url'; review?: ReviewField };
  const fields: InputField[] = [
    { key: 'name', label: 'Full name *', placeholder: 'Visitor name', review: 'name' },
    { key: 'whatsapp', label: 'Mobile / WhatsApp', placeholder: 'Include country code', keyboard: 'phone-pad', review: 'contact' },
    { key: 'email', label: 'Email address', placeholder: 'name@company.com', keyboard: 'email-address', review: 'contact' },
    { key: 'company', label: 'Company', placeholder: 'Organization name', review: 'company_name' },
    { key: 'designation', label: 'Designation', placeholder: 'Job title' },
  ];

  const extraFields: InputField[] = [
    { key: 'secondaryPhone', label: 'Alternate phone', placeholder: 'Include country code', keyboard: 'phone-pad' },
    { key: 'secondaryEmail', label: 'Alternate email', placeholder: 'name@company.com', keyboard: 'email-address' },
    { key: 'companyWebsite', label: 'Company website', placeholder: 'www.company.com', keyboard: 'url' },
    { key: 'personalWebsite', label: 'Other website or profile', placeholder: 'https://…', keyboard: 'url' },
  ];

  const renderField = (field: InputField) => {
    const needsReview = !!field.review && draft.reviewFields.includes(field.review);
    return (
      <View key={field.key}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
          <Text style={styles.fieldLabel}>{field.label}</Text>
          {needsReview && <Text style={{ fontSize: 12, fontWeight: '600', color: colors.amber, marginBottom: 6 }}>Check OCR</Text>}
        </View>
        <TextInput accessibilityLabel={needsReview ? field.label + ', check scanned value' : field.label}
          style={[styles.input, needsReview && { borderColor: '#C98527', backgroundColor: '#FFF9EC' }]}
          editable={!saving} placeholder={field.placeholder} placeholderTextColor={colors.muted}
          value={form[field.key]} keyboardType={field.keyboard || 'default'}
          autoCapitalize={field.keyboard ? 'none' : 'words'} autoCorrect={!field.keyboard}
          onChangeText={value => handleChange(field.key, value)} />
      </View>
    );
  };

  const renderOptions = (key: keyof VisitorForm, options: string[]) => (
    <View style={styles.optionGroup}>
      {options.map(option => {
        const active = form[key] === option || (key === 'visitorCategory' && form[key].trim() === option);
        const tone = key === 'leadImportance' ? priorityTone(option) : null;
        return <Pressable key={option} accessibilityRole="button" accessibilityState={{ selected: active }}
          onPress={() => handleChange(key, active ? '' : option)}
          style={[styles.optionChip, active && styles.optionChipActive, active && tone && { backgroundColor: tone.bg, borderColor: tone.fg }]}>
          <Text style={[styles.optionChipText, active && styles.optionChipTextActive, tone && { color: tone.fg }]}>
            {option === 'Not Important' ? 'Low' : option}
          </Text>
        </Pressable>;
      })}
    </View>
  );

  return (
    <SafeAreaView style={styles.screen} edges={['bottom', 'left', 'right']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          <View style={{ gap: 8 }}>
            <Text style={styles.title} accessibilityRole="header">{draft.rawOcr ? 'Review scanned details' : 'Visitor registration'}</Text>
            <Text style={styles.subtitle}>Name and at least one contact method are required.</Text>
            {draft.rawOcr ? <View style={styles.banner}><Text style={styles.bannerText}>Card scanned · Check the extracted information before saving.</Text></View> : null}
            {!!draft.cardPhotos.length && <View style={{ flexDirection: 'row', gap: 8 }}>
              {draft.cardPhotos.map((path, i) => <Image key={path} source={{ uri: photoUri(path) }} style={{ flex: 1, height: 88, borderRadius: 10, backgroundColor: colors.surface }} resizeMode="contain" accessibilityLabel={'Visiting card photo ' + (i + 1)} />)}
            </View>}
            {draftStatus !== 'idle' && <View style={styles.status} accessibilityLiveRegion="polite">
              <StatusDot label={draftStatus === 'saved' ? 'Draft saved on device' : draftStatus === 'saving' ? 'Saving draft…' : 'Draft not saved'} warning={draftStatus !== 'saved'} />
              {draftStatus === 'error' && <Pressable accessibilityRole="button" onPress={() => void persistDraft(current.current)}><Text style={styles.actionText}>Retry</Text></Pressable>}
            </View>}
          </View>
          <View style={styles.card} pointerEvents={saving ? 'none' : 'auto'}>
            <Text style={styles.sectionTitle} accessibilityRole="header">Contact details</Text>
            {fields.map(renderField)}
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: showExtraContacts }} onPress={() => setShowExtraContacts(!showExtraContacts)} style={styles.actionRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.sectionTitle}>Additional contact details</Text>
                <Text style={styles.sectionHint}>{hasExtraContacts(draft) ? 'Alternate contacts or websites included' : 'Alternate phone, email and websites'}</Text>
              </View>
              <Text style={styles.actionText}>{showExtraContacts ? 'Hide' : 'Show'}</Text>
            </Pressable>
            {showExtraContacts && extraFields.map(renderField)}
          </View>
          <View style={styles.card} pointerEvents={saving ? 'none' : 'auto'}>
            <Text style={styles.sectionTitle} accessibilityRole="header">Lead classification</Text>
            {draft.erp ? <>
              <View style={styles.banner}><Text style={styles.bannerText}>ERP {draft.erp.mode==='live'?'LIVE':'TEST ONLY'} · {draft.erp.account.name} · {draft.erp.account.company === 'compage' ? 'Compage' : 'Intute AI'}</Text></View>
              {draft.erp.mode!=='live'&&<Text style={styles.subtitle}>Use a name starting with TEST, an example.com email and no mobile. Only fictional cards or photos.</Text>}
              <Text style={styles.fieldLabel}>ERP exhibition</Text><Text style={styles.subtitle}>{draft.erp.exhibition.name}</Text>
              <Text style={styles.fieldLabel}>Lead importance</Text>
              <ChoiceRow options={draft.erp.importance.map(o => ({ value: o.value, label: o.label }))} value={form.leadImportance.toLowerCase().replace(/ /g,'_')} onChange={value => handleChange('leadImportance', value === 'not_important' ? 'Not Important' : value === 'important' ? 'Important' : 'Average')}/>
              <Text style={styles.fieldLabel}>ERP visitor category</Text>
              <ChoiceRow options={[{value:'',label:'Unassigned'},...draft.erp.categories.map(c=>({value:String(c.id),label:c.name}))]} value={String(draft.erp.categoryId ?? '')} onChange={value => {
                const old = current.current; if (!old.erp || busy.current) return;
                void persistDraft({ ...old, erp: { ...old.erp, categoryId: value ? Number(value) : null }, form: { ...old.form, visitorCategory: old.erp.categories.find(c=>String(c.id)===value)?.name || '' } });
              }}/>
            </> : <>
            <Text style={styles.fieldLabel}>Exhibition</Text>
            <ChoiceRow options={[{ value: '', label: 'Unassigned' }, ...exhibitions.map(e => ({ value: e.id, label: e.location ? e.name + ' · ' + e.location : e.name }))]} value={form.exhibitionId} onChange={value => handleChange('exhibitionId', value)} />
            <Text style={styles.fieldLabel}>Lead importance</Text>
            {renderOptions('leadImportance', leadOptions)}
            <Text style={styles.fieldLabel}>Client for</Text>
            {renderOptions('clientType', clientOptions)}
            <Text style={styles.fieldLabel}>Visitor category</Text>
            {renderOptions('visitorCategory', visitorCategories)}
            </>}
          </View>
          <View style={styles.card} pointerEvents={saving ? 'none' : 'auto'}>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: showAdditional }}
              onPress={() => setShowAdditional(!showAdditional)} style={styles.actionRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.sectionTitle}>Notes & selfie</Text>
                <Text style={styles.sectionHint}>{form.comments || selfiePath ? 'Additional details included' : 'Optional visitor details'}</Text>
              </View>
              <Text style={styles.actionText}>{showAdditional ? 'Hide' : 'Add'}</Text>
            </Pressable>
            {showAdditional && <>
              <View>
                <Text style={styles.fieldLabel}>Meeting notes</Text>
                <TextInput accessibilityLabel="Meeting notes" style={[styles.input, styles.commentsInput]}
                  placeholder="Purpose of visit, discussion or follow-up" placeholderTextColor={colors.muted}
                  multiline editable={!saving} value={form.comments} onChangeText={value => handleChange('comments', value)} />
              </View>
              <Text style={styles.fieldLabel}>Visitor selfie</Text>
              <View style={styles.actionRow}>
                {selfiePath && <Image source={{ uri: selfiePath.startsWith('file://') ? selfiePath : 'file://' + selfiePath }}
                  style={{ width: 64, height: 64, borderRadius: 10, backgroundColor: colors.background }} accessibilityLabel="Captured visitor selfie" />}
                <Pressable accessibilityRole="button" onPress={openCamera} style={styles.optionalButton}>
                  <Text style={styles.actionText}>{selfiePath ? 'Retake selfie' : 'Capture selfie'}</Text>
                </Pressable>
                {selfiePath && <Pressable accessibilityRole="button" onPress={async () => {
                  if (busy.current) return;
                  const previous = current.current.selfiePath;
                  if (await persistDraft({ ...current.current, selfiePath: null })) await removeFile(previous);
                }} style={{ paddingVertical: 12 }}><Text style={styles.remove}>Remove</Text></Pressable>}
              </View>
            </>}
          </View>
          {draftStatus !== 'idle' && <Pressable accessibilityRole="button" onPress={discardCurrentDraft} disabled={saving}>
            <Text style={styles.danger}>Discard draft</Text>
          </Pressable>}
        </ScrollView>
        <View style={styles.footer}>
          {savedNotice ? <View style={styles.status}><StatusDot label="Visitor saved locally · Ready for another" /></View> :
            <Text style={styles.footerHint}>Records are saved to this device.</Text>}
          <View style={styles.footerRow}>
            <View style={styles.footerItem}><ActionButton label="Save visitor" onPress={() => void handleSubmit(false)} busy={saving && saveIntent === 'save'} disabled={saving} secondary /></View>
            <View style={styles.footerItem}><ActionButton label="Save & scan next" onPress={() => void handleSubmit(true)} busy={saving && saveIntent === 'scan'} disabled={saving} /></View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

export default VisitorDetails;
