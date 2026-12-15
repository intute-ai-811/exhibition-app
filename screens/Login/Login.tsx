import React, { useState } from 'react';
import { Alert, Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '../../src/ui/theme';
import { ActionButton, ChoiceRow } from '../../src/ui/components';
import { useERPState, signInERP, chooseERPExhibition, signOutERP, runERP, switchERPMode } from '../../src/erp/service';
export default function Login() {
  const state = useERPState();
  const [email,setEmail] = useState('');
  const [password,setPassword] = useState('');
  const [visible,setVisible] = useState(false);
  return <SafeAreaView style={styles.screen}>
    <KeyboardAvoidingView behavior={Platform.OS==='ios'?'padding':undefined} style={styles.screen}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <View style={styles.brand}><Image source={require('../../assets/intuteai_logo.png')} resizeMode="contain" style={styles.logo} accessibilityLabel="Intute AI"/><Text style={styles.brandName}>ExhibitionApp</Text></View>
        <View style={styles.hero}><Text style={styles.heroTitle}>Welcome back.</Text><Text style={styles.heroSub}>Sign in with your ERP employee account to register and manage exhibition visitors.</Text></View>
        <View style={styles.card}>
          <Text style={styles.heading}>Employee sign-in</Text>
          <Text style={styles.label}>ERP email</Text>
          <TextInput style={styles.input} accessibilityLabel="ERP email" value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" textContentType="username" editable={!state.busy} placeholder="name@company.com" placeholderTextColor={colors.muted}/>
          <Text style={styles.label}>Password</Text>
          <View style={styles.passwordRow}>
            <TextInput style={styles.passwordInput} accessibilityLabel="ERP password" value={password} onChangeText={setPassword} secureTextEntry={!visible} autoCapitalize="none" autoCorrect={false} textContentType="password" editable={!state.busy} placeholder="Enter your password" placeholderTextColor={colors.muted} />
            <Pressable accessibilityRole="button" accessibilityLabel={visible?'Hide password':'Show password'} onPress={()=>setVisible(!visible)} style={styles.show}><Text style={styles.link}>{visible?'Hide':'Show'}</Text></Pressable>
          </View>
          <View style={styles.notice}><Text style={styles.noticeText}>One ERP login for both modes. Select Test or Live ERP after signing in, based on the exhibitions available to your account.</Text></View>
          {state.message !== '' && <Text accessibilityLiveRegion="polite" style={styles.error}>{state.message}</Text>}
          <ActionButton label="Sign in" disabled={!email.trim()||!password} busy={state.busy} onPress={()=>{ const value=password;setPassword('');setVisible(false);void signInERP(email,value); }}/>
        </View>
        <Text style={styles.footer}>Your password is never saved. After sign-in, visitor registration works offline.</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}
export function ERPModeSelector(){
  const state=useERPState();
  const choose = (value:string)=>{
    if (value===state.mode || state.busy) return;
    if (value==='test') { void switchERPMode('test'); return; }
    Alert.alert('Enable live ERP?', 'Real visitor details and photos will sync to your company’s active ERP exhibition. Confirm only after the test has been verified.',[
      {text:'Cancel',style:'cancel'},{text:'Enable live mode',onPress:()=>void switchERPMode('live')},
    ]);
  };
  return <View style={styles.modeBox}>
    <Text style={styles.label}>Connection mode</Text>
    <View pointerEvents={state.busy?'none':'auto'}>
      <ChoiceRow value={state.mode} options={state.modes.map(m=>({value:m,label:m==='test'?'Test mode':'Live ERP'}))} onChange={choose}/>
    </View>
    {!state.modes.includes('live') && <Text style={styles.footer}>Live ERP is unavailable for this account. Rahul must assign a non-test active exhibition and enable employee access. Test exhibition #2 is never used for real visitors.</Text>}
    {!state.modes.includes('test') && <Text style={styles.footer}>This account has no dedicated test exhibition.</Text>}
  </View>;
}
export function ExhibitionSelection() {
  const state = useERPState();
  return <SafeAreaView style={styles.screen}>
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.brand}><Image source={require('../../assets/intuteai_logo.png')} style={styles.logo} resizeMode="contain"/><Text style={styles.brandName}>ExhibitionApp</Text></View>
      <View style={styles.hero}><Text style={styles.heroTitle}>Choose exhibition</Text><Text style={styles.heroSub}>Signed in as {state.account?.name} · {state.account?.company==='compage'?'Compage':'Intute AI'}</Text></View>
      <View style={styles.card}>
        <ERPModeSelector/>
        <Text style={styles.heading}>{state.mode==='test'?'Test exhibition':'Active exhibitions'}</Text>
        <Text style={styles.noticeText}>{state.mode==='test'?'Fictional data only.':'All new visitors will be associated with the exhibition you select.'}</Text>
        {(state.reference?.exhibitions||[]).map(event=><Pressable key={event.id} accessibilityRole="button" accessibilityLabel={'Select '+event.name} disabled={state.busy} onPress={()=>void chooseERPExhibition(event.id)} style={styles.event}>
          <View style={styles.eventText}><Text style={styles.label}>{event.name}</Text><Text style={styles.footer}>{[event.venue,event.city].filter(Boolean).join(' · ')}</Text></View><Text style={styles.link}>Select ›</Text>
        </Pressable>)}
        {!state.reference?.exhibitions.length&&<Text style={styles.error}>You are signed in. No exhibition is available in this mode. Select an available mode or ask Rahul to assign an exhibition.</Text>}
        {!!state.message&&<Text accessibilityLiveRegion="polite" style={styles.footer}>{state.message}</Text>}
        <ActionButton label="Refresh exhibitions" secondary disabled={state.busy} onPress={()=>void runERP(true)}/>
        <ActionButton label="Logout / switch account" secondary onPress={()=>void signOutERP()}/>
      </View>
    </ScrollView>
  </SafeAreaView>;
}
const styles=StyleSheet.create({
  screen:{flex:1,backgroundColor:colors.background},
  content:{flexGrow:1,width:'100%',maxWidth:560,alignSelf:'center',paddingHorizontal:24,paddingVertical:28,gap:24,justifyContent:'center'},
  brand:{flexDirection:'row',alignItems:'center',gap:12},logo:{width:68,height:42},brandName:{fontSize:19,fontWeight:'800',color:colors.ink},
  hero:{gap:8},heroTitle:{fontSize:34,fontWeight:'800',color:colors.ink,letterSpacing:-0.8},heroSub:{fontSize:16,lineHeight:24,color:colors.muted},
  card:{backgroundColor:colors.surface,borderColor:colors.border,borderWidth:1,borderRadius:22,padding:22,gap:13},
  heading:{fontSize:22,fontWeight:'800',color:colors.ink,marginBottom:4},label:{fontSize:14,color:colors.ink,fontWeight:'700'},
  input:{borderColor:colors.border,borderWidth:1,borderRadius:12,minHeight:54,paddingHorizontal:14,color:colors.ink,fontSize:16,backgroundColor:colors.background},
  passwordRow:{flexDirection:'row',alignItems:'center',borderColor:colors.border,borderWidth:1,borderRadius:12,backgroundColor:colors.background},
  passwordInput:{flex:1,minHeight:54,paddingHorizontal:14,fontSize:16,color:colors.ink},show:{padding:14},link:{color:colors.primary,fontWeight:'700'},
  notice:{backgroundColor:colors.amberSoft,padding:12,borderRadius:10},noticeText:{fontSize:13,lineHeight:20,color:colors.ink,fontWeight:'600'},error:{color:colors.red,fontSize:14,lineHeight:20},
  modeBox:{gap:8},footer:{color:colors.muted,fontSize:13,lineHeight:20},event:{flexDirection:'row',alignItems:'center',padding:16,borderColor:colors.border,borderWidth:1,borderRadius:12,gap:10},eventText:{flex:1,gap:4},
});
