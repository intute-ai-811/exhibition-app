import React, { useCallback, useRef, useState } from 'react';
import { Alert, Platform, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, usePreventRemove } from '@react-navigation/native';
import { BackupEntry, createBackup, deleteBackup, listBackups, restoreBackup, shareBackup, pickBackupFile, importBackupFile } from '../../utils/backup';
import { ActionButton } from '../../src/ui/components';
import styles from '../VisitorDetails/VisitorDetails.styles';

export default function Backups() {
  const [entries,setEntries]=useState<BackupEntry[]>([]);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(false);
  const lock=useRef(false);
  const [picking,setPicking]=useState(false);
  const cancelPick=useRef<(() => void) | null>(null);
  const refresh=useCallback(async()=>{
    setLoading(true);setError(false);
    try{setEntries(await listBackups());}catch{setError(true);}finally{setLoading(false);}
  },[]);
  useFocusEffect(useCallback(()=>{void refresh();},[refresh]));
  usePreventRemove(busy,()=>Alert.alert('Backup operation in progress','Please wait.'));
  const run=async(operation:()=>Promise<void>)=>{
    if(lock.current)return;
    lock.current=true;setBusy(true);
    try{await operation();}catch(error){Alert.alert('Backup operation failed',error instanceof Error?error.message:'Try again.');}
    finally{lock.current=false;setBusy(false);}
  };
  const create=(photos:boolean)=>void run(async()=>{
    const result=await createBackup(photos);
    await refresh();
    Alert.alert('Backup created',`${result.count} saved visitors included.${result.missingPhotos ? ' '+result.missingPhotos+' previously missing photos could not be copied.' : ''}`);
  });
  const importFile=()=>void run(async()=>{
    setPicking(true);
    const cancel = new Promise<null>(resolve => { cancelPick.current=()=>resolve(null); });
    try {
      const uri=await pickBackupFile(cancel);
      if (!uri) return;
      setPicking(false);
      await importBackupFile(uri);
      await refresh();
      Alert.alert('Backup imported','Choose Restore missing records on the imported backup.');
    } finally { cancelPick.current=null; setPicking(false); }
  });
  const restore=(entry:BackupEntry)=>Alert.alert('Restore backup?', 'Missing visitors and exhibitions will be added. Existing visitors will not be overwritten. Unfinished drafts are not changed.',[
    {text:'Cancel',style:'cancel'},{text:'Restore',onPress:()=>void run(async()=>{
      const result=await restoreBackup(entry.name);
      Alert.alert('Restore complete',`${result.added} visitors restored. ${result.skipped} existing visitors left unchanged.`);
    })}
  ]);
  const remove=(entry:BackupEntry)=>Alert.alert('Delete backup?', 'This removes this backup file, not the saved visitor records.',[
    {text:'Cancel',style:'cancel'},{text:'Delete',style:'destructive',onPress:()=>void run(async()=>{await deleteBackup(entry.name);await refresh();})}
  ]);
  return <SafeAreaView style={styles.screen} edges={['bottom','left','right']}>
    <ScrollView contentContainerStyle={styles.container} refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh}/>}>
      <Text style={styles.title}>Backup & restore</Text>
      <Text style={styles.subtitle}>Keep a separate copy of your saved exhibition leads. Backups contain sensitive visitor information; share only with trusted destinations.</Text>
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Create backup</Text>
        <ActionButton label="Full backup with photos" onPress={()=>create(true)} busy={busy} disabled={loading}/>
        <ActionButton label="Data-only backup" onPress={()=>create(false)} secondary disabled={busy||loading}/>
        <Text style={styles.sectionHint}>Full backups are limited to 40 MB. Data-only backups include visitor text and exhibitions, not attachments. Unfinished drafts are excluded.</Text>
      </View>
      {Platform.OS==='android'&&<View style={styles.card}>
        <Text style={styles.sectionTitle}>Import saved backup</Text>
        <ActionButton label="Choose backup file" onPress={importFile} secondary disabled={busy||loading}/>
        {picking&&<ActionButton label="Cancel file selection" secondary onPress={()=>cancelPick.current?.()}/>}
      </View>}
      <Text style={styles.sectionTitle}>Local backups</Text>
      {error&&<ActionButton label="Retry" onPress={refresh} secondary/>}
      {!loading&&!entries.length&&<Text style={styles.subtitle}>No backups created yet.</Text>}
      {entries.map(entry=><View style={styles.card} key={entry.name}>
        <Text style={styles.sectionTitle}>{new Date(entry.date).toLocaleString()}</Text>
        <Text style={styles.subtitle}>{(entry.size/1024/1024).toFixed(2)} MB · JSON backup</Text>
        <ActionButton label="Restore missing records" onPress={()=>restore(entry)} disabled={busy} secondary/>
        <View style={{flexDirection:'row',gap:8}}>
          <View style={{flex:1}}><ActionButton label="Share backup" onPress={()=>void run(()=>shareBackup(entry.name))} disabled={busy} secondary/></View>
          <View style={{flex:1}}><ActionButton label="Delete backup" onPress={()=>remove(entry)} disabled={busy} secondary/></View>
        </View>
      </View>)}
      <Text style={styles.sectionHint}>Local backups remain on this device. Share a copy to a secure location before uninstalling the app. External file import is available on Android; iOS currently restores local backups only.</Text>
    </ScrollView>
  </SafeAreaView>;
}
