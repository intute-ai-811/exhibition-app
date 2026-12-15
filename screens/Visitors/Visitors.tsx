import React, { useCallback, useDeferredValue, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Image, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../src/ui/navigation';
import { deleteVisitor, Exhibition, getAllVisitors, getVisitorList, getExhibitions, VisitorRecord } from '../../Database/visitorDB';
import { exportToCSV } from '../../utils/exportCSV';
import { removeManagedPhotos, photoUri } from '../../utils/visitorFiles';
import { applyVisitorFilters, VisitorFilters } from '../../Logic/visitorPresentation';
import { ActionButton, ChoiceRow, initials, PriorityPill } from '../../src/ui/components';
import { colors } from '../../src/ui/theme';

const defaults: VisitorFilters = { query: '', exhibition: 'all', priority: '', category: '', client: '', today: false, period: 'all' };
const categories = ['Vendor','Partner','Investor','OEM/Fleet Manager','Dealer','Supplier','Consultant','Others'];
const option = (value: string) => ({ value, label: value === 'Not Important' ? 'Low' : value });
const any = (values: string[]) => [{value: '', label: 'Any'}, ...values.map(option)];

function VisitorItem({ record, expanded, onPress, onEdit, onDelete, onImage, onERPPhotos, disabled }: {
  record: VisitorRecord; expanded: boolean; onPress: () => void; onEdit: () => void;
  onDelete: () => void; onERPPhotos:()=>void; onImage: (path: string) => void; disabled: boolean;
}) {
  const details = [
    ['Exhibition', record.exhibitionName || 'Unassigned'],
    ['Mobile', record.whatsapp], ['Email', record.email], ['Alternate phone', record.secondaryPhone],
    ['Alternate email', record.secondaryEmail], ['Company website', record.companyWebsite],
    ['Other website', record.personalWebsite], ['Designation', record.designation],
    ['Category', record.visitorCategory], ['Client', record.clientType], ['Notes', record.comments],
  ];
  const photos = [...record.cardPhotos.map((path, i) => ({path, label: 'Card photo ' + (i+1)})),
    ...(record.selfiePath ? [{path:record.selfiePath, label:'Visitor selfie'}] : [])];
  const openContact = (url: string) => Linking.openURL(url).catch(() => Alert.alert('Unable to open contact', 'Check whether the appropriate app is installed.'));
  const phone = (record.whatsapp || record.secondaryPhone || '').replace(/[^+\d]/g,'');
  const email = record.email || record.secondaryEmail;
  return <View style={styles.card}>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={onPress} style={styles.cardHead}>
      <View style={styles.avatar}><Text style={styles.initial}>{initials(record.name)}</Text></View>
      <View style={styles.person}>
        <Text style={styles.name}>{record.name || 'Unnamed visitor'}</Text>
        <Text style={styles.muted} numberOfLines={expanded ? undefined : 1}>{record.company || record.email || record.whatsapp || 'No company'}</Text>
        <Text style={styles.muted} numberOfLines={1}>{record.exhibitionName || 'Unassigned'}</Text>
        <Text style={[styles.muted, record.erpState === 'failed' && {color:colors.red}]}>{record.erpState ? 'ERP · '+record.erpState : 'Local only'}</Text>
      </View>
      <PriorityPill priority={record.leadImportance} /><Text style={styles.chevron}>{expanded ? '−' : '+'}</Text>
    </Pressable>
    {expanded && <View style={styles.details}>
      {details.filter(([, value]) => !!value).map(([label, value]) => <View key={label}><Text style={styles.label}>{label}</Text><Text selectable style={styles.value}>{value}</Text></View>)}
      {photos.length > 0 && <View style={{ gap: 8 }}><Text style={styles.label}>Attachments</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {photos.map(({ path, label }) => <Pressable key={path} accessibilityRole="button" accessibilityLabel={'View ' + label} onPress={() => onImage(path)} style={{ width: 88, gap: 4 }}>
            <Image source={{uri: photoUri(path)}} style={{width: 88, height: 70, borderRadius: 8, backgroundColor: colors.background}} resizeMode="contain" />
            <Text style={styles.muted}>{label}</Text>
          </Pressable>)}
        </View>
      </View>}
      <View style={styles.actions}>
        {!!phone && <Pressable onPress={() => openContact('tel:' + phone)} accessibilityRole="button" style={styles.action}><Text style={styles.clear}>Call</Text></Pressable>}
        {!!phone && phone.startsWith('+') && <Pressable onPress={() => openContact('https://wa.me/' + phone.slice(1))} accessibilityRole="button" style={styles.action}><Text style={styles.clear}>WhatsApp</Text></Pressable>}
        {!!email && <Pressable onPress={() => openContact('mailto:' + encodeURIComponent(email))} accessibilityRole="button" style={styles.action}><Text style={styles.clear}>Email</Text></Pressable>}
      </View>
      {!!record.erpError && <Text style={styles.muted}>ERP: {record.erpError}</Text>}
      {record.erpState==='synced'&&<ActionButton secondary label="ERP record & photos" onPress={onERPPhotos}/>}
      <Text style={styles.muted}>Saved {record.createdAt ? new Date(record.createdAt).toLocaleString() : '—'}</Text>
      <View style={styles.actions}>
        <View style={{ flex:1 }}><ActionButton label="Edit visitor" secondary onPress={onEdit} disabled={disabled}/></View>
        <View style={{ flex:1 }}><ActionButton label={record.erpState ? "ERP record · deletion locked" : "Delete"} secondary onPress={onDelete} disabled={disabled || !!record.erpState}/></View>
      </View>
    </View>}
  </View>;
}

export default function Visitors() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList,'Visitors'>>();
  const [records, setRecords] = useState<VisitorRecord[]>([]);
  const [events, setEvents] = useState<Exhibition[]>([]);
  const [filters, setFilters] = useState<VisitorFilters>(defaults);
  const [showFilters, setShowFilters] = useState(false);
  const [image, setImage] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [loading, setLoading] = useState(true); const [error, setError] = useState(false);
  const [exporting, setExporting] = useState(false); const [deleting, setDeleting] = useState(false);
  const generation = useRef(0); const lock = useRef(false);
  const refresh = useCallback(async () => {
    const id = ++generation.current; setLoading(true); setError(false);
    try {
      const [rows, exhibitions] = await Promise.all([getVisitorList(),getExhibitions()]);
      if (id === generation.current) { setRecords(rows); setEvents(exhibitions); }
    } catch { if (id === generation.current) setError(true); }
    finally { if (id === generation.current) setLoading(false); }
  }, []);
  useFocusEffect(useCallback(() => { void refresh(); return () => { ++generation.current; }; }, [refresh]));
  const deferredFilters = useDeferredValue(filters);
  const filtered = useMemo(() => applyVisitorFilters(records, deferredFilters), [records,deferredFilters]);
  const filtering = deferredFilters !== filters;
  const setFilter = <K extends keyof VisitorFilters>(key: K, value: VisitorFilters[K]) => setFilters(current => ({...current,[key]:value}));
  const active = Boolean(filters.exhibition !== 'all' || filters.priority || filters.category || filters.client || filters.today || filters.period === 'week');
  const handleExport = async () => {
    if (lock.current || !filtered.length || filtering) return;
    lock.current = true; setExporting(true);
    try { await exportToCSV(applyVisitorFilters(await getAllVisitors(), filters)); }
    catch { Alert.alert('Export failed', 'Please try again.'); }
    finally { lock.current = false; setExporting(false); }
  };
  const confirmDelete = (record: VisitorRecord) => Alert.alert('Delete visitor?', `Permanently delete ${record.name || 'this visitor'} and their saved photos from this device? A prior backup can restore the record.`, [
    {text:'Cancel',style:'cancel'}, {text:'Delete',style:'destructive',onPress: async () => {
      if (lock.current) return;
      lock.current=true; setDeleting(true);
      try {
        const removed = await deleteVisitor(record.id);
        if (removed) await removeManagedPhotos([removed.selfiePath,...removed.cardPhotos]);
        else { Alert.alert('Deletion unavailable','ERP-linked visitors cannot be deleted from the app.'); return; }
        setExpanded(null); await refresh();
      } catch { Alert.alert('Delete failed','Please try again.'); }
      finally { lock.current=false; setDeleting(false); }
    }},
  ]);
  return <SafeAreaView style={styles.screen} edges={['bottom','left','right']}>
    <View style={styles.header}>
      <TextInput accessibilityLabel="Search saved visitors" value={filters.query || ''} onChangeText={value => setFilter('query',value)}
        placeholder="Search name, company or contact" placeholderTextColor={colors.muted} style={styles.search}
        autoCapitalize="none" autoCorrect={false} returnKeyType="search" />
      <View style={styles.countRow}>
        <Text style={styles.muted}>{loading ? 'Loading…' : filtering ? 'Updating results…' : error ? 'Unable to load visitors' : `${filtered.length} of ${records.length} visitors`}</Text>
        <Pressable accessibilityRole="button" onPress={() => setShowFilters(true)}><Text style={styles.clear}>{active?'Filters active':'Filter visitors'} ›</Text></Pressable>
      </View>
      {active && <Pressable accessibilityRole="button" onPress={() => setFilters(current => ({...defaults,query:current.query}))}>
        <Text style={styles.clear}>Clear filters</Text>
      </Pressable>}
    </View>
    {error ? <View style={styles.center}><ActionButton label="Retry" onPress={refresh} /></View> :
      loading && !records.length ? <ActivityIndicator color={colors.primary} style={{marginTop:32}} /> :
      <FlatList data={filtered} keyExtractor={r=>String(r.id)}
        renderItem={({item})=><VisitorItem record={item} expanded={expanded===item.id}
          onPress={()=>setExpanded(expanded===item.id?null:item.id)} onEdit={()=>navigation.navigate('EditVisitor',{id:item.id})}
          onDelete={()=>confirmDelete(item)} onERPPhotos={()=>navigation.navigate('ERPPhotos',{id:item.id})} onImage={setImage} disabled={deleting||exporting}/>}
        contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled" refreshing={loading} onRefresh={refresh}
        ListEmptyComponent={<Text style={styles.empty}>{records.length?'No visitors match these filters.':'No visitors saved yet.'}</Text>}/>}
    <View style={styles.footer}><ActionButton label={`Export ${filtered.length} visitor${filtered.length===1?'':'s'} (CSV)`} onPress={handleExport} busy={exporting} disabled={!filtered.length||error||loading||deleting||filtering} secondary /></View>
    <Modal visible={showFilters} animationType="slide" onRequestClose={()=>setShowFilters(false)}>
      <SafeAreaView style={styles.screen}><ScrollView contentContainerStyle={{padding:20,gap:14}}>
        <Text style={styles.name}>Filter visitors</Text>
        <Text style={styles.label}>Exhibition</Text>
        <ChoiceRow options={[{value:'all',label:'All exhibitions'},{value:'',label:'Unassigned'},...events.map(e=>({value:e.id,label:e.location ? e.name + ' · ' + e.location : e.name}))]} value={filters.exhibition??'all'} onChange={v=>setFilter('exhibition',v)}/>
        <Text style={styles.label}>Priority</Text><ChoiceRow options={any(['Important','Average','Not Important'])} value={filters.priority||''} onChange={v=>setFilter('priority',v)}/>
        <Text style={styles.label}>Category</Text><ChoiceRow options={any(categories)} value={filters.category||''} onChange={v=>setFilter('category',v)}/>
        <Text style={styles.label}>Client</Text><ChoiceRow options={any(['Compage','Intute AI'])} value={filters.client||''} onChange={v=>setFilter('client',v)}/>
        <Text style={styles.label}>Date</Text><ChoiceRow options={[{value:'all',label:'Any date'},{value:'today',label:'Today'},{value:'week',label:'Last 7 days'}]} value={filters.today?'today':filters.period==='week'?'week':'all'} onChange={v=>setFilters(f=>({...f,today:v==='today',period:v==='week'?'week':'all'}))}/>
      </ScrollView><View style={styles.footer}>
        <ActionButton label={`Show ${filtered.length} visitors`} onPress={()=>setShowFilters(false)}/>
      </View></SafeAreaView>
    </Modal>
    <Modal visible={!!image} animationType="fade" onRequestClose={()=>setImage(null)}>
      <SafeAreaView style={{flex:1,backgroundColor:'#101D2D'}}>
        {!!image&&<Image source={{uri:photoUri(image)}} style={{flex:1,width:'100%'}} resizeMode="contain" accessibilityLabel="Visitor attachment"/>}
        <View style={{padding:12}}><ActionButton label="Close photo" onPress={()=>setImage(null)}/></View>
      </SafeAreaView>
    </Modal>
  </SafeAreaView>;
}
const styles=StyleSheet.create({
  screen:{flex:1,backgroundColor:colors.background},header:{padding:16,paddingBottom:8,gap:8},
  search:{borderWidth:1,borderColor:colors.border,backgroundColor:colors.surface,borderRadius:12,paddingHorizontal:14,paddingVertical:13,fontSize:15,color:colors.ink,minHeight:50},
  countRow:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},clear:{color:colors.primary,fontWeight:'700',padding:5},
  muted:{color:colors.muted,fontSize:13},center:{flex:1,justifyContent:'center',padding:20,gap:16},list:{padding:16,paddingTop:6,gap:10,width:'100%',maxWidth:680,alignSelf:'center'},
  card:{borderWidth:1,borderColor:colors.border,borderRadius:16,backgroundColor:colors.surface},cardHead:{flexDirection:'row',alignItems:'center',padding:13,gap:10,minHeight:72},
  avatar:{width:40,height:40,borderRadius:20,alignItems:'center',justifyContent:'center',backgroundColor:colors.primarySoft},initial:{color:colors.primaryDark,fontWeight:'800'},
  person:{flex:1,minWidth:0,gap:4},name:{color:colors.ink,fontWeight:'700',fontSize:15},chevron:{color:colors.primary,fontSize:21,fontWeight:'700'},
  details:{borderTopWidth:1,borderColor:colors.border,padding:15,gap:10},label:{color:colors.muted,fontSize:13,fontWeight:'600',marginBottom:3},
  value:{color:colors.ink,fontSize:15,lineHeight:21},empty:{color:colors.muted,textAlign:'center',padding:20},
  footer:{padding:12,borderTopWidth:1,borderColor:colors.border,backgroundColor:colors.surface},actions:{flexDirection:'row',gap:8,flexWrap:'wrap'},
  action:{borderWidth:1,borderColor:colors.border,borderRadius:10,padding:6,minHeight:44,justifyContent:'center'},
});
