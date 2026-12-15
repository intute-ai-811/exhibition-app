import React, { useEffect } from 'react';
import { StatusBar, ActivityIndicator, View, Text } from 'react-native';
import { DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import HomeScreen from './screens/Homescreen/Homescreen';
import CaptureCard from './screens/CardCapture/CardCapture';
import VisitorDetails from './screens/VisitorDetails/VisitorDetails';
import Visitors from './screens/Visitors/Visitors';
import EditVisitor from './screens/EditVisitor/EditVisitor';
import ERPPhotos from './screens/ERPPhotos/ERPPhotos';
import ERP from './screens/ERP/ERP';
import Login, { ExhibitionSelection } from './screens/Login/Login';
import { startERPMonitor, useERPState } from './src/erp/service';
import AppRecovery from './src/ui/AppRecovery';
import { colors } from './src/ui/theme';
import type { RootStackParamList } from './src/ui/navigation';

const Stack = createNativeStackNavigator<RootStackParamList>();
const theme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: colors.background,
    card: colors.surface,
    text: colors.ink,
    border: colors.border,
    primary: colors.primary,
  },
};

export default function App() {
  useEffect(() => startERPMonitor(), []);
  const erp = useERPState();
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="dark-content" />
      <AppRecovery>
      {!erp.ready ? <View style={{flex:1,justifyContent:'center',alignItems:'center',gap:12,backgroundColor:colors.background}}><ActivityIndicator color={colors.primary}/><Text style={{color:colors.muted}}>Opening secure session…</Text></View>
      : !erp.signedIn ? <Login />
      : !erp.registration ? <ExhibitionSelection />
      : <NavigationContainer theme={theme} key={erp.account?.company+':'+erp.account?.userId+':'+erp.mode}>
        <Stack.Navigator screenOptions={{
          headerTintColor: colors.ink,
          headerTitleStyle: { fontWeight: '700' },
          headerShadowVisible: false,
          headerStyle: { backgroundColor: colors.surface },
          contentStyle: { backgroundColor: colors.background },
        }}>
          <Stack.Screen name="Home" component={HomeScreen} options={{ headerShown: false }} />
          <Stack.Screen name="CaptureCard" component={CaptureCard} options={{ title: 'Scan card' }} />
          <Stack.Screen name="VisitorDetails" component={VisitorDetails} options={{ title: 'New visitor' }} />
          <Stack.Screen name="Visitors" component={Visitors} options={{ title: 'Saved visitors' }} />
          <Stack.Screen name="EditVisitor" component={EditVisitor} options={{ title: 'Edit visitor' }} />
          <Stack.Screen name="ERPPhotos" component={ERPPhotos} options={{ title: 'ERP record & photos' }} />
          <Stack.Screen name="ERP" component={ERP} options={{ title: 'ERP & sync' }} />
        </Stack.Navigator>
      </NavigationContainer>}
      </AppRecovery>
    </SafeAreaProvider>
  );
}
