import React,{useEffect,useState} from 'react';
import { ActivityIndicator, Image, Text, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { RootStackParamList } from '../../src/ui/navigation';
import type { VisitorDetails } from '../../src/erp/contract';
import { loadRemotePhoto,loadRemoteVisitor } from '../../src/erp/service';
import { ActionButton } from '../../src/ui/components';
import { colors } from '../../src/ui/theme';

export default function ERPPhotos(){
  const id=useRoute<RouteProp<RootStackParamList,'ERPPhotos'>>().params.id;
  const [details,setDetails]=useState<VisitorDetails|null>(null);
  const [image,setImage]=useState<string|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState(false);
  useEffect(()=>{
    let alive=true;
    loadRemoteVisitor(id).then(d=>{if(alive)setDetails(d);}).catch(()=>{if(alive)setError(true);}).finally(()=>{if(alive)setLoading(false);});
    return()=>{alive=false;};
  },[id]);
  const show=async(photoId:number)=>{
    setLoading(true);setError(false);setImage(null);
    try{setImage(await loadRemotePhoto(id,photoId));}catch{setError(true);}finally{setLoading(false);}
  };
  return <SafeAreaView style={styles.screen} edges={['bottom','left','right']}>
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.title}>{details?.name||'ERP photos'}</Text>
      <Text style={styles.label}>Private ERP attachments · Internet required</Text>
      {details?.status&&<Text style={styles.label}>Follow-up status: {details.status}</Text>}
      {(details?.photos||[]).map((p,i)=><ActionButton key={p.id} secondary disabled={loading} label={'View '+p.kind+' '+(i+1)} onPress={()=>void show(p.id)}/>)}
      {details&&!details.photos?.length&&<Text style={styles.label}>No uploaded photos yet.</Text>}
      {loading&&<ActivityIndicator color={colors.primary}/>}
      {error&&<Text style={styles.error}>Unable to retrieve this ERP attachment. Check your connection and try again.</Text>}
      {!!image&&<Image source={{uri:image}} style={styles.image} resizeMode="contain" accessibilityLabel="Private ERP attachment"/>}
    </ScrollView>
  </SafeAreaView>;
}
const styles=StyleSheet.create({screen:{flex:1,backgroundColor:colors.background},content:{padding:20,gap:14,width:'100%',maxWidth:680,alignSelf:'center'},title:{fontSize:24,fontWeight:'800',color:colors.ink},label:{color:colors.muted,fontSize:14},error:{color:colors.red},image:{width:'100%',height:420,backgroundColor:colors.surface,borderRadius:12}});
