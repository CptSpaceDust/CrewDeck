using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace CrewDeckAppGuard {
 class Guard {
  static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
  static string directory,configFile,keyFile,journalFile,statusFile;
  static Dictionary<long,Held> held=new Dictionary<long,Held>();
  static Dictionary<long,Cover> covers=new Dictionary<long,Cover>();
  static readonly int session=Process.GetCurrentProcess().SessionId;
  static bool ending;
  public class Held { public long hwnd{get;set;} public int pid{get;set;} public long started{get;set;} public string image{get;set;} public bool maximized{get;set;} public bool minimized{get;set;} public bool covered{get;set;} public bool wasEnabled{get;set;} }
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc visitor,IntPtr state);
  delegate bool EnumProc(IntPtr h,IntPtr s);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsHungAppWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] static extern bool EnableWindow(IntPtr h,bool enabled);
  [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr h,int cmd);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out int pid);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out RECT rect);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h,uint cmd);
  [DllImport("user32.dll",EntryPoint="SetWindowLongPtrW",SetLastError=true)] static extern IntPtr SetWindowLongPtr(IntPtr h,int index,IntPtr value);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h,IntPtr after,int x,int y,int w,int height,uint flags);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access,bool inherit,int pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h,uint flags,StringBuilder path,ref uint size);
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern bool GetVolumeNameForVolumeMountPoint(string root,StringBuilder name,int size);
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern bool GetVolumeInformation(string root,StringBuilder name,int len,out uint serial,out uint mx,out uint flags,StringBuilder fs,int fslen);
  [StructLayout(LayoutKind.Sequential)] struct RECT {public int left,top,right,bottom;}
  sealed class Cover:Form {
    public Cover(){FormBorderStyle=FormBorderStyle.None;StartPosition=FormStartPosition.Manual;ShowInTaskbar=false;BackColor=Color.Black;AutoScaleMode=AutoScaleMode.None;Text="CrewDeck protected window";Size=new Size(1,1);}
    protected override bool ShowWithoutActivation{get{return true;}}
    protected override CreateParams CreateParams{get{var p=base.CreateParams;p.ExStyle|=0x08000080;return p;}}
    protected override void WndProc(ref Message m){if(m.Msg==0x21){m.Result=new IntPtr(3);return;}base.WndProc(ref m);}
  }
  static Dictionary<string,object> Read(string file){if(!File.Exists(file))return new Dictionary<string,object>();if(new FileInfo(file).Length>512*1024)throw new IOException("Configuration size");return Json.Deserialize<Dictionary<string,object>>(File.ReadAllText(file));}
  static string S(Dictionary<string,object> o,string k){object v;return o.TryGetValue(k,out v)?Convert.ToString(v):"";}
  static bool B(Dictionary<string,object> o,string k){object v;return o.TryGetValue(k,out v)&&v is bool&&(bool)v;}
  static void Write(string file,object value){string tmp=file+".tmp";File.WriteAllText(tmp,Json.Serialize(value),new UTF8Encoding(false));if(File.Exists(file))File.Replace(tmp,file,null);else File.Move(tmp,file);}
  static string Hash(string input){using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(input))).Replace("-","").ToLowerInvariant();}
  static bool Equal(string a,string b){if(a.Length!=b.Length||a.Length!=64)return false;int diff=0;for(int i=0;i<a.Length;i++)diff|=a[i]^b[i];return diff==0;}
  static string Canon(string p){try{return Path.GetFullPath(p).TrimEnd('\\');}catch{return "";}}
  static string Image(int pid){IntPtr h=OpenProcess(0x1000,false,pid);if(h==IntPtr.Zero)return "";try{var b=new StringBuilder(32768);uint n=(uint)b.Capacity;return QueryFullProcessImageName(h,0,b,ref n)?Canon(b.ToString()):"";}finally{CloseHandle(h);}}
  static bool Allowed(string p){
    string x=Canon(p),win=Canon(Environment.GetFolderPath(Environment.SpecialFolder.Windows));
    if(x.Length==0||!x.EndsWith(".exe",StringComparison.OrdinalIgnoreCase)||!Path.IsPathRooted(p)||x.StartsWith(@"\\",StringComparison.Ordinal)||x.StartsWith(win+"\\",StringComparison.OrdinalIgnoreCase))return false;
    string n=Path.GetFileNameWithoutExtension(x).ToLowerInvariant();
    string[] denied={"crewdeck","crewdeckappguard","explorer","taskmgr","cmd","powershell","pwsh","regedit","msiexec","winlogon","csrss","lsass","services","svchost","msmpeng","securityhealthsystray","securityhealthservice","openai.codex","codex"};
    return !denied.Contains(n)&&!n.StartsWith("crewdeckappguard")&&!n.Contains("antivirus")&&!n.Contains("defender");
  }
  static HashSet<string> Targets(Dictionary<string,object> config){var result=new HashSet<string>(StringComparer.OrdinalIgnoreCase);object data;if(!B(config,"enabled")||!config.TryGetValue("apps",out data))return result;foreach(object v in (System.Collections.IEnumerable)data){var x=v as Dictionary<string,object>;if(x==null)continue;string p=S(x,"path");if(Allowed(p))result.Add(Canon(p));if(result.Count>=32)break;}return result;}
  static string NormSerial(string s){return s.Trim().TrimEnd('\\').Replace("-","").ToUpperInvariant();}
  static bool MatchesRoot(string root,string expected){var guid=new StringBuilder(200);if(GetVolumeNameForVolumeMountPoint(root,guid,guid.Capacity)&&NormSerial(guid.ToString())==NormSerial(expected))return true;if(System.Text.RegularExpressions.Regex.IsMatch(expected,"^[0-9a-fA-F-]{8,10}$")){uint serial,mx,flags;if(GetVolumeInformation(root,null,0,out serial,out mx,out flags,null,0)&&NormSerial(serial.ToString("X8"))==NormSerial(expected))return true;}return false;}
  static bool KeyPresent(Dictionary<string,object> config){
    if(!B(config,"enabled"))return false;string expected=S(config,"driveSerial"),id=S(config,"keyId"),hash=S(config,"keyHash");if(expected.Length==0||id.Length==0||hash.Length!=64)return false;
    foreach(var drive in DriveInfo.GetDrives()){try{if(drive.DriveType!=DriveType.Fixed&&drive.DriveType!=DriveType.Removable)continue;var root=drive.RootDirectory.FullName;if(!MatchesRoot(root,expected))continue;var k=Read(Path.Combine(root,".crewdeck-access-key.json"));if(S(k,"keyId")==id&&Equal(Hash(S(k,"secret")),hash))return true;}catch{}}
    return false;
  }
  // -1 means inaccessible momentarily: retain the recovery record, never enable an unknown window.
  static int Identity(Held item,IntPtr h){
    try{if(!IsWindow(h))return 0;int pid;GetWindowThreadProcessId(h,out pid);if(pid!=item.pid)return 0;using(var p=Process.GetProcessById(pid)){if(p.SessionId!=session||p.StartTime.ToUniversalTime().Ticks!=item.started)return 0;string image=Image(pid);if(image.Length==0)return -1;return String.Equals(image,item.image,StringComparison.OrdinalIgnoreCase)?1:0;}}
    catch(ArgumentException){return 0;}catch{return -1;}
  }
  static void SaveHeld(){if(held.Count==0){if(File.Exists(journalFile))File.Delete(journalFile);}else Write(journalFile,held.Values.ToArray());}
  static void CloseCover(long key){Cover cover;if(covers.TryGetValue(key,out cover)){covers.Remove(key);try{cover.Close();cover.Dispose();}catch{}}}
  static void Restore(HashSet<string> targets,bool all){
    bool dirty=false;
    foreach(var pair in held.ToArray()){
      var h=new IntPtr(pair.Key);int identity=Identity(pair.Value,h);
      if(identity==0){CloseCover(pair.Key);held.Remove(pair.Key);dirty=true;continue;}
      if(!all&&targets.Contains(pair.Value.image)&&pair.Value.covered)continue;
      CloseCover(pair.Key);if(identity<0)continue;
      if(pair.Value.covered){if(pair.Value.wasEnabled&&!IsWindowEnabled(h)){if(IsHungAppWindow(h))continue;EnableWindow(h,true);if(!IsWindowEnabled(h))continue;}}
      else if(!IsWindowVisible(h)){ShowWindowAsync(h,pair.Value.minimized?7:pair.Value.maximized?3:4);if(!IsWindowVisible(h))continue;}
      held.Remove(pair.Key);dirty=true;
    }
    if(dirty)SaveHeld();
  }
  static bool PositionCover(long key,IntPtr target){
    if(!IsWindowVisible(target)||IsIconic(target)){CloseCover(key);return true;}
    RECT r;if(!GetWindowRect(target,out r)||r.right<=r.left||r.bottom<=r.top)return false;
    Cover c;
    try{
      if(!covers.TryGetValue(key,out c)||c.IsDisposed){CloseCover(key);c=new Cover();var handle=c.Handle;SetWindowLongPtr(handle,-8,target);if(GetWindow(handle,4)!=target){c.Dispose();return false;}covers[key]=c;}
      // An owned, nonactivating window stays directly above this particular target.
      // It is not globally topmost and does not obstruct unrelated applications.
      SetWindowPos(c.Handle,IntPtr.Zero,r.left,r.top,r.right-r.left,r.bottom-r.top,0x0010|0x0004|0x0200|0x0040);
      if(!c.Visible)c.Show();
      return IsWindowVisible(c.Handle)&&GetWindow(c.Handle,4)==target;
    }catch{CloseCover(key);return false;}
  }
  static int failures,matched;
  static void Lock(HashSet<string> targets){
    Restore(targets,false);failures=0;matched=0;
    EnumWindows(delegate(IntPtr h,IntPtr unused){
      try{
        if(!IsWindowVisible(h))return true;int pid;GetWindowThreadProcessId(h,out pid);if(pid<=0||pid==Process.GetCurrentProcess().Id)return true;
        string image=Image(pid);if(!Allowed(image)||!targets.Contains(image))return true;
        using(var p=Process.GetProcessById(pid)){
          if(p.SessionId!=session)return true;matched++;
          long key=h.ToInt64();Held prior;
          if(held.TryGetValue(key,out prior)){int identity=Identity(prior,h);if(identity<0){failures++;return true;}if(identity==0){CloseCover(key);held.Remove(key);prior=null;}}
          if(prior==null){prior=new Held{hwnd=key,pid=pid,started=p.StartTime.ToUniversalTime().Ticks,image=image,covered=true,wasEnabled=IsWindowEnabled(h)};held[key]=prior;try{SaveHeld();}catch{held.Remove(key);failures++;return true;}}
          if(IsWindowEnabled(h)){
            // Keep track of the application's original state before making the change.
            if(!prior.wasEnabled){prior.wasEnabled=true;try{SaveHeld();}catch{prior.wasEnabled=false;failures++;return true;}}
            if(!IsHungAppWindow(h))EnableWindow(h,false);
          }
          bool covered=PositionCover(key,h);
          if(IsWindowEnabled(h)||!covered)failures++;
        }
      }catch{failures++;}return true;
    },IntPtr.Zero);
    foreach(var pair in held.ToArray()){var h=new IntPtr(pair.Key);if(!IsWindowVisible(h)||IsIconic(h))CloseCover(pair.Key);}
  }
  static string lastStatus="";static long lastHeartbeat;
  static void Status(string state,int targets){try{long now=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();string stamp=state+":"+targets+":"+held.Count+":"+covers.Count+":"+failures;if(lastStatus==stamp&&now-lastHeartbeat<1500)return;Write(statusFile,new {protocol=2,state=state,targets=targets,matched=matched,covered=covers.Count,hidden=0,blocked=held.Count,failures=failures,heartbeat=now});lastStatus=stamp;lastHeartbeat=now;}catch{}}
  [STAThread] static int Main(string[] args){
    if(args.Length!=1)return 2;
    directory=Canon(args[0]);if(String.IsNullOrEmpty(directory)||!Directory.Exists(directory))return 2;
    configFile=Path.Combine(directory,"protected-apps.json");keyFile=Path.Combine(directory,"access-key.json");journalFile=Path.Combine(directory,"protected-windows-recovery.json");statusFile=Path.Combine(directory,"app-guard-status.json");
    try{SetProcessDpiAwarenessContext(new IntPtr(-4));}catch{}
    Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
    bool acquired=false;using(var mutex=new Mutex(false,"Local\\CrewDeckAppGuard."+Hash(directory.ToUpperInvariant()).Substring(0,24))){
      try{try{acquired=mutex.WaitOne(0);}catch(AbandonedMutexException){acquired=true;}if(!acquired)return 0;
        try{if(File.Exists(journalFile)){var items=Json.Deserialize<Held[]>(File.ReadAllText(journalFile));foreach(var item in items)held[item.hwnd]=item;}}catch{}
        AppDomain.CurrentDomain.ProcessExit+=delegate{ending=true;try{Restore(new HashSet<string>(),true);}catch{}};
        var empty=new HashSet<string>(StringComparer.OrdinalIgnoreCase);HashSet<string> targets=empty;int errors=0;bool absent=false;long nextCheck=0,nextLock=0;
        var clock=Stopwatch.StartNew();
        while(!ending){
          Application.DoEvents();long now=clock.ElapsedMilliseconds;
          if(now>=nextCheck){
            nextCheck=now+550;
            try{
              var config=Read(configFile);var key=Read(keyFile);targets=Targets(config);string owner=S(config,"ownerExe");
              if(!File.Exists(owner)||targets.Count==0||!B(key,"enabled")){absent=false;Restore(empty,true);matched=failures=0;Status(held.Count==0?"off":"restoring",targets.Count);if(held.Count==0){SaveHeld();break;}}
              else{
                string serial=S(key,"driveSerial");bool supported=serial.StartsWith(@"\\?\Volume{",StringComparison.OrdinalIgnoreCase)||System.Text.RegularExpressions.Regex.IsMatch(serial,"^[0-9a-fA-F-]{8,10}$");
                if(!supported){absent=false;Restore(empty,true);Status("unsupported-key",targets.Count);}
                else{absent=!KeyPresent(key);if(!absent){Restore(empty,true);matched=failures=0;Status(held.Count==0?"key-connected":"restoring",targets.Count);}}
              }errors=0;
            }catch{if(++errors>=3){absent=false;try{Restore(empty,true);}catch{}Status("error",0);}}
          }
          if(absent&&now>=nextLock){nextLock=now+200;try{Lock(targets);Status(failures>0?"partial":matched>0?"key-absent":"waiting-app",targets.Count);}catch{Status("error",targets.Count);}}
          // Follow moving/resizing windows without stealing focus.
          if(absent)foreach(var pair in covers.ToArray()){try{Held owner;int pid;GetWindowThreadProcessId(new IntPtr(pair.Key),out pid);if(!held.TryGetValue(pair.Key,out owner)||pid!=owner.pid){CloseCover(pair.Key);continue;}PositionCover(pair.Key,new IntPtr(pair.Key));}catch{}}
          Thread.Sleep(50);
        }
      }finally{if(acquired){try{Restore(new HashSet<string>(),true);}catch{}foreach(var c in covers.Values.ToArray())try{c.Dispose();}catch{}mutex.ReleaseMutex();}}
    }return 0;
  }
 }
}
