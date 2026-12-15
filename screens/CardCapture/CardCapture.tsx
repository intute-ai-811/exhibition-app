import React, { useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, ActivityIndicator, Alert, Linking, Image, ScrollView, GestureResponderEvent } from 'react-native';
import { Camera, useCameraDevice } from 'react-native-vision-camera';
import TextRecognition from '@react-native-ml-kit/text-recognition';
import { useIsFocused, useNavigation, usePreventRemove } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { launchImageLibrary } from 'react-native-image-picker';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAppActive } from '../../utils/useAppActive';
import { removeFile, storeCardPhoto, removeManagedPhotos } from '../../utils/visitorFiles';
import { extractCardFields, assessScan, CardFields } from '../../Logic/Extraction';
import { ActionButton } from '../../src/ui/components';
import type { RootStackParamList } from '../../src/ui/navigation';
import { colors } from '../../src/ui/theme';
import styles from './CardCapture.styles';

type Preview = { uri: string; temporaryPath: string | null };
type Scan = { sides: string[]; fields: CardFields; photos: string[] };
type Stage = 'capture' | 'preview' | 'review';

export default function CaptureCard() {
  const camera = useRef<Camera>(null);
  const device = useCameraDevice('back');
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList, 'CaptureCard'>>();
  const focused = useIsFocused();
  const appActive = useAppActive();
  const [permission, setPermission] = useState('checking');
  const [stage, setStage] = useState<Stage>('capture');
  const [preview, setPreview] = useState<Preview | null>(null);
  const previewRef = useRef<Preview | null>(null);
  const [scan, setScan] = useState<Scan | null>(null);
  const ownedPhotos = useRef<string[]>([]);
  const [busyLabel, setBusyLabel] = useState('');
  const [torch, setTorch] = useState(false);
  const [ready, setReady] = useState(false);
  const [cameraFailed, setCameraFailed] = useState(false);
  const [focusPoint, setFocusPoint] = useState<{ x: number; y: number } | null>(null);
  const focusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busy = useRef(false);
  const mounted = useRef(true);
  const focusedRef = useRef(focused);
  focusedRef.current = focused;

  const updatePreview = (next: Preview | null) => {
    const previous = previewRef.current;
    previewRef.current = next;
    if (mounted.current) setPreview(next);
    if (previous?.temporaryPath && previous.temporaryPath !== next?.temporaryPath) {
      void removeFile(previous.temporaryPath);
    }
  };

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      void removeFile(previewRef.current?.temporaryPath ?? null);
      void removeManagedPhotos(ownedPhotos.current);
      if (focusTimer.current) clearTimeout(focusTimer.current);
    };
  }, []);

  const requestPermission = async () => {
    try {
      const status = await Camera.requestCameraPermission();
      if (mounted.current) setPermission(status);
    } catch {
      if (mounted.current) setPermission('denied');
    }
  };

  useEffect(() => {
    if (focused && appActive) setPermission(Camera.getCameraPermissionStatus());
    else setTorch(false);
  }, [focused, appActive]);

  useEffect(() => {
    if (Camera.getCameraPermissionStatus() === 'not-determined') void requestPermission();
  }, []);

  usePreventRemove(Boolean(busyLabel || preview || scan), ({ data }) => {
    if (busyLabel) {
      Alert.alert('Please wait', 'The current scan operation needs to finish.');
      return;
    }
    Alert.alert('Discard unfinished scan?', 'The current card scan has not been sent to registration yet.', [
      { text: 'Keep scanning', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => navigation.dispatch(data.action) },
    ]);
  });

  const manualEntry = () => {
    if (busy.current) return;
    if (scan) {
      continueToForm();
      return;
    }
    updatePreview(null);
    setStage('capture');
    setTorch(false);
    navigation.navigate('VisitorDetails');
  };

  const continueToForm = () => {
    if (busy.current || !scan) return;
    const rawOcr = scan.sides.join('\n\n');
    const ocrData = scan.fields;
    const cardPhotos = scan.photos;
    ownedPhotos.current = []; // Registration now owns these files.
    updatePreview(null);
    setScan(null);
    setStage('capture');
    setReady(false);
    setTorch(false);
    navigation.navigate('VisitorDetails', { rawOcr, ocrData, cardPhotos });
  };

  const acquire = async (source: 'camera' | 'gallery') => {
    if (busy.current) return;
    if (source === 'camera' && (!camera.current || !ready || !focused || !appActive)) return;
    busy.current = true;
    setBusyLabel(source === 'camera' ? 'Taking photo…' : 'Opening gallery…');
    let acquired: Preview | null = null;
    try {
      if (source === 'camera') {
        const photo = await camera.current!.takePhoto();
        acquired = { uri: 'file://' + photo.path, temporaryPath: photo.path };
      } else {
        const result = await launchImageLibrary({ mediaType: 'photo', quality: 1 });
        if (result.didCancel) return;
        const uri = result.assets?.[0]?.uri;
        if (result.errorCode || !uri) throw new Error('No image selected');
        // Do not delete a gallery URI; it may reference the user's original.
        acquired = { uri, temporaryPath: null };
      }
      if (!mounted.current || !focusedRef.current) {
        await removeFile(acquired.temporaryPath);
        return;
      }
      updatePreview(acquired);
      setTorch(false);
      setReady(false);
      setStage('preview');
    } catch {
      if (mounted.current) Alert.alert('Could not open card image', 'Try again or use manual entry.');
    } finally {
      busy.current = false;
      if (mounted.current) setBusyLabel('');
    }
  };

  const readCard = async () => {
    if (busy.current || !previewRef.current) return;
    busy.current = true;
    setBusyLabel('Reading card…');
    try {
      const result = await TextRecognition.recognize(previewRef.current.uri);
      const raw = result.blocks.map(block => block.text).join('\n').trim();
      if (assessScan(raw) === 'empty') {
        Alert.alert('No readable text', 'Check focus, lighting and card position. Retake the photo or use manual entry.');
        return;
      }
      if (!mounted.current || !focusedRef.current) return;
      const sides = [...(scan?.sides ?? []), raw];
      const fields = extractCardFields(sides.join('\n\n'));
      let photo: string | null = null;
      try {
        photo = await storeCardPhoto(previewRef.current.uri);
      } catch {
        // Low storage or a provider read error must not force the operator
        // to retype contact information that OCR has already extracted.
        if (!mounted.current || !focusedRef.current) return;
        const keepText = await new Promise<boolean>(resolve => Alert.alert(
          'Could not retain card photo',
          'The text was read successfully, but the original image could not be stored. Continue with the extracted information only?',
          [{ text: 'Retry', style: 'cancel', onPress: () => resolve(false) },
            { text: 'Continue without photo', onPress: () => resolve(true) }],
          { cancelable: true, onDismiss: () => resolve(false) },
        ));
        if (!keepText) return;
      }
      if (!mounted.current || !focusedRef.current) { await removeManagedPhotos([photo]); return; }
      const photos = [...(scan?.photos ?? []), ...(photo ? [photo] : [])];
      ownedPhotos.current = photos;
      setScan({ sides, fields, photos });
      updatePreview(null);
      setStage('review');
    } catch {
      if (mounted.current) Alert.alert('Unable to read card', 'Try reading again, retake the photo, or use manual entry.');
    } finally {
      busy.current = false;
      if (mounted.current) setBusyLabel('');
    }
  };

  const retake = () => {
    if (busy.current) return;
    updatePreview(null);
    setReady(false);
    setStage('capture');
  };

  const startBack = () => {
    if (busy.current) return;
    setReady(false);
    setCameraFailed(false);
    setStage('capture');
  };

  const resetScan = () => {
    if (busy.current) return;
    updatePreview(null);
    void removeManagedPhotos(ownedPhotos.current);
    ownedPhotos.current = [];
    setScan(null);
    setReady(false);
    setTorch(false);
    setCameraFailed(false);
    setStage('capture');
  };

  const tapFocus = async (event: GestureResponderEvent) => {
    if (!camera.current || !device?.supportsFocus || !ready || busy.current) return;
    const point = { x: event.nativeEvent.locationX, y: event.nativeEvent.locationY };
    setFocusPoint(point);
    if (focusTimer.current) clearTimeout(focusTimer.current);
    focusTimer.current = setTimeout(() => setFocusPoint(null), 1200);
    try { await camera.current.focus(point); } catch { /* Retain normal automatic focus. */ }
  };

  const side = scan ? 'Back of card' : 'Front of card';

  if (stage === 'preview' && preview) return (
    <SafeAreaView style={styles.screen} edges={['left', 'right', 'bottom']}>
      <View style={styles.previewTop}>
        <Text style={styles.previewTitle}>{side} · Photo preview</Text>
        <Text style={styles.previewHint}>Check that the whole card is visible and the text is sharp.</Text>
      </View>
      <Image source={{ uri: preview.uri }} style={styles.photo} resizeMode="contain" accessibilityLabel="Captured visiting card" />
      <View style={styles.resultBottom}>
        {!!busyLabel && <Text style={styles.sub} accessibilityLiveRegion="polite">{busyLabel}</Text>}
        <View style={styles.previewActions}>
          <View style={styles.equal}><ActionButton label="Retake" secondary disabled={!!busyLabel} onPress={retake} /></View>
          <View style={styles.equal}><ActionButton label="Read card" busy={!!busyLabel} onPress={readCard} /></View>
        </View>
        <Pressable accessibilityRole="button" disabled={!!busyLabel} onPress={scan ? () => { updatePreview(null); setStage('review'); } : manualEntry}>
          <Text style={styles.link}>{scan ? 'Skip back of card' : 'Enter manually instead'}</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );

  if (stage === 'review' && scan) {
    const fields = scan.fields;
    const quality = assessScan(scan.sides.join('\n\n'), fields);
    const extracted = [
      ['Name', fields.name], ['Company', fields.company_name], ['Designation', fields.designation],
      ['Mobile / phone', fields.phone_primary], ['Alternate phone', fields.phone_secondary],
      ['Email', fields.email_primary], ['Alternate email', fields.email_secondary],
      ['Website', fields.company_website], ['Other website', fields.personal_website],
    ];
    return (
      <SafeAreaView style={styles.resultScreen} edges={['left', 'right', 'bottom']}>
        <ScrollView contentContainerStyle={styles.resultScroll}>
          <Text style={styles.title} accessibilityRole="header">Review scan</Text>
          <Text style={styles.sub}>Confirm the detected details. You can correct them in the registration form.</Text>
          <View style={quality === 'limited' ? styles.warn : styles.success}>
            <Text style={quality === 'limited' ? styles.warnText : styles.successText}>
              {quality === 'limited' ? 'Limited readable text. A sharper, well-lit image may help.' : scan.sides.length === 2 ? 'Both sides processed' : 'Front of card processed'}
            </Text>
          </View>
          <View style={styles.resultCard}>
            {extracted.map(([label, value]) => <View key={label}>
              <Text style={styles.resultLabel}>{label}</Text>
              <Text selectable style={[styles.resultValue, !value && { color: colors.muted, fontWeight: '400' }]}>{value || 'Not detected'}</Text>
            </View>)}
          </View>
          {scan.photos.length < scan.sides.length && <View style={styles.warn}><Text style={styles.warnText}>Some card photos were not retained. Extracted contact details are still available.</Text></View>}
          {!!fields.review_fields.length && <View style={styles.warn}><Text style={styles.warnText}>Some details are missing or inferred. Check the highlighted fields when registering.</Text></View>}
          <Pressable accessibilityRole="button" onPress={resetScan}><Text style={styles.link}>Start scan again</Text></Pressable>
        </ScrollView>
        <View style={styles.resultBottom}>
          <ActionButton label="Continue to visitor details" onPress={continueToForm} />
          {scan.sides.length === 1 && <ActionButton label="Scan back of card" secondary onPress={startBack} />}
        </View>
      </SafeAreaView>
    );
  }

  if (permission !== 'granted' || !device || cameraFailed) return (
    <SafeAreaView style={styles.resultScreen} edges={['left', 'right', 'bottom']}>
      <View style={styles.fallback}>
        <Text style={styles.title}>{cameraFailed ? 'Camera unavailable' : permission === 'checking' ? 'Checking camera access…' : permission !== 'granted' ? 'Camera access needed' : 'No rear camera found'}</Text>
        <Text style={styles.sub}>Allow camera access to scan the {scan ? 'back' : 'front'} of the card, or choose a photo from the gallery.</Text>
        {permission === 'checking' && <ActivityIndicator color={colors.primary} />}
        {cameraFailed && <ActionButton label="Retry camera" onPress={() => { setCameraFailed(false); setReady(false); }} />}
        {permission !== 'granted' && permission !== 'checking' && <ActionButton label={permission === 'not-determined' ? 'Allow camera access' : 'Open settings'} onPress={() => {
          if (permission === 'not-determined') void requestPermission();
          else Linking.openSettings().catch(() => Alert.alert('Settings unavailable', 'Enable camera access in device settings.'));
        }} />}
        <ActionButton label="Choose from gallery" busy={!!busyLabel} onPress={() => void acquire('gallery')} />
        <ActionButton label={scan ? 'Continue with front only' : 'Enter manually'} secondary disabled={!!busyLabel} onPress={manualEntry} />
      </View>
    </SafeAreaView>
  );

  return (
    <SafeAreaView style={styles.screen} edges={['left', 'right', 'bottom']}>
      <View style={styles.cameraArea}>
        <Camera ref={camera} style={styles.absoluteFill} device={device} photo isActive={focused && appActive}
          torch={torch && device.hasTorch ? 'on' : 'off'} onInitialized={() => setReady(true)}
          onError={() => { setReady(false); setTorch(false); setCameraFailed(true); }} />
        <Pressable style={styles.absoluteFill} accessibilityLabel="Tap to focus camera" onPress={tapFocus} />
        <View style={styles.overlay} pointerEvents="none">
          <View style={styles.guide}>
            <View style={[styles.corner, styles.topLeft]} /><View style={[styles.corner, styles.topRight]} />
            <View style={[styles.corner, styles.bottomLeft]} /><View style={[styles.corner, styles.bottomRight]} />
          </View>
          <Text style={styles.guideText}>Align the card within the frame</Text>
        </View>
        {focusPoint && <View pointerEvents="none" style={[styles.focus, { left: focusPoint.x - 30, top: focusPoint.y - 30 }]} />}
        <View style={styles.topBar}>
          <View style={styles.sidePill}><Text style={styles.sideText}>{side}</Text></View>
          {device.hasTorch && <Pressable accessibilityRole="button" accessibilityState={{ selected: torch }} onPress={() => setTorch(!torch)}
            style={[styles.lightButton, torch && styles.lightActive]} disabled={!!busyLabel || !ready}>
            <Text style={[styles.lightText, torch && styles.lightActiveText]}>Light {torch ? 'on' : 'off'}</Text>
          </Pressable>}
        </View>
      </View>
      <View style={styles.bottom}>
        <Text style={styles.instruction}>{busyLabel || (!ready ? 'Starting camera…' : device.supportsFocus ? 'Tap the card to focus. Avoid glare and shadows.' : 'Hold steady. Avoid glare and shadows.')}</Text>
        <View style={styles.controls}>
          <Pressable style={[styles.sideButton, !!busyLabel && styles.disabled]} accessibilityRole="button" disabled={!!busyLabel} onPress={() => void acquire('gallery')}><Text style={styles.controlText}>Gallery</Text></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Capture visiting card" style={[styles.shutter, (!ready || !!busyLabel) && styles.disabled]}
            disabled={!ready || !!busyLabel} onPress={() => void acquire('camera')}>
            {busyLabel ? <ActivityIndicator color="#FFFFFF" /> : <View style={styles.shutterInner} />}
          </Pressable>
          <Pressable style={[styles.sideButton, !!busyLabel && styles.disabled]} accessibilityRole="button" disabled={!!busyLabel} onPress={manualEntry}>
            <Text style={styles.controlText}>{scan ? 'Skip back' : 'Manual'}</Text>
          </Pressable>
        </View>
      </View>
    </SafeAreaView>
  );
}
