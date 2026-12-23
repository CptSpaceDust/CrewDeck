using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace CrewDeckAppGuard {
 class Guard {
  static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
  static string directory,configFile,keyFile,journalFile,statusFile;
  static Dictionary<long,Held> held = new Dictionary<long,Held>();
  static int session = Process.GetCurrentProcess().SessionId;
  static bool ending;
  public class Held { public long hwnd{get;set;} public int pid{get;set;} public long started{get;set;} public string image{get;set;} public bool maximized{get;set;} public bool minimized{get;set;} }
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc visitor,IntPtr state);
  delegate bool EnumProc(IntPtr h,IntPtr s);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr h,int cmd);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out int pid);
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern bool GetVolumeNameForVolumeMountPoint(string root,StringBuilder name,int size);
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern bool GetVolumeInformation(string root,StringBuilder name,int len,out uint serial,out uint mx,out uint flags,StringBuilder fs,int fslen);
  static Dictionary<string,object> Read(string file) {
    if(!File.Exists(file)) return new Dictionary<string,object>();
    if(new FileInfo(file).Length>512*1024) throw new IOException("Configuration size");
    return Json.Deserialize<Dictionary<string,object>>(File.ReadAllText(file));
  }
  static string S(Dictionary<string,object> o,string k){object v;return o.TryGetValue(k,out v)?Convert.ToString(v):"";}
  static bool B(Dictionary<string,object> o,string k){object v;return o.TryGetValue(k,out v)&&v is bool&&(bool)v;}
  static void Write(string file,object value) {
    string tmp=file+".tmp";File.WriteAllText(tmp,Json.Serialize(value),new UTF8Encoding(false));
    if(File.Exists(file))File.Replace(tmp,file,null);else File.Move(tmp,file);
  }
  static string Hash(string input){using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(input))).Replace("-","").ToLowerInvariant();}
  static bool Equal(string a,string b){if(a.Length!=b.Length||a.Length!=64)return false;int diff=0;for(int i=0;i<a.Length;i++)diff|=a[i]^b[i];return diff==0;}
  static string Canon(string p){try{return Path.GetFullPath(p).TrimEnd('\\');}catch{return "";}}
  static bool Allowed(string p) {
    string x=Canon(p),win=Canon(Environment.GetFolderPath(Environment.SpecialFolder.Windows));
    if(x.Length==0||!x.EndsWith(".exe",StringComparison.OrdinalIgnoreCase)||!Path.IsPathRooted(p)||x.StartsWith(@"\\",StringComparison.Ordinal)||x.StartsWith(win+"\\",StringComparison.OrdinalIgnoreCase))return false;
    string n=Path.GetFileNameWithoutExtension(x).ToLowerInvariant();
    string[] denied={"crewdeck","crewdeckappguard","explorer","taskmgr","cmd","powershell","pwsh","regedit","msiexec","winlogon","csrss","lsass","services","svchost","msmpeng","securityhealthsystray","securityhealthservice","openai.codex","codex"};
    return !denied.Contains(n)&&!n.StartsWith("crewdeckappguard")&&!n.Contains("antivirus")&&!n.Contains("defender");
  }
  static HashSet<string> Targets(Dictionary<string,object> config) {
    var result=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    object data;if(!B(config,"enabled")||!config.TryGetValue("apps",out data))return result;
    foreach(object v in (System.Collections.IEnumerable)data){
      var x=v as Dictionary<string,object>;if(x==null)continue;
      string p=S(x,"path");if(Allowed(p))result.Add(Canon(p));if(result.Count>=32)break;
    }return result;
  }
  static string NormSerial(string s){return s.Trim().TrimEnd('\\').Replace("-","").ToUpperInvariant();}
  static bool MatchesRoot(string root,string expected) {
    var guid=new StringBuilder(200);
    if(GetVolumeNameForVolumeMountPoint(root,guid,guid.Capacity)&&NormSerial(guid.ToString())==NormSerial(expected))return true;
    if(System.Text.RegularExpressions.Regex.IsMatch(expected,"^[0-9a-fA-F-]{8,10}$")){
      uint serial,mx,flags;if(GetVolumeInformation(root,null,0,out serial,out mx,out flags,null,0)&&NormSerial(serial.ToString("X8"))==NormSerial(expected))return true;
    }return false;
  }
  static bool KeyPresent(Dictionary<string,object> config){
    if(!B(config,"enabled"))return false;
    string expected=S(config,"driveSerial"),id=S(config,"keyId"),hash=S(config,"keyHash");
    if(expected.Length==0||id.Length==0||hash.Length!=64)return false;
    foreach(var drive in DriveInfo.GetDrives()){
      try{
        if(drive.DriveType!=DriveType.Fixed&&drive.DriveType!=DriveType.Removable)continue;
        var root=drive.RootDirectory.FullName;if(!MatchesRoot(root,expected))continue;
        var k=Read(Path.Combine(root,".crewdeck-access-key.json"));if(S(k,"keyId")==id&&Equal(Hash(S(k,"secret")),hash))return true;
      }catch{}
    }return false;
  }
  static bool Identity(Held item,IntPtr h, out Process p){
    p=null;try{
      if(!IsWindow(h))return false;
      int pid;GetWindowThreadProcessId(h,out pid);if(pid!=item.pid)return false;
      p=Process.GetProcessById(pid);
      if(p.SessionId!=session||p.StartTime.ToUniversalTime().Ticks!=item.started||!String.Equals(Canon(p.MainModule.FileName),item.image,StringComparison.OrdinalIgnoreCase)){p.Dispose();p=null;return false;}return true;
    }catch{if(p!=null)p.Dispose();p=null;return false;}
  }
  static void SaveHeld(){if(held.Count==0){if(File.Exists(journalFile))File.Delete(journalFile);}else Write(journalFile,held.Values.ToArray());}
  static void Restore(HashSet<string> targets,bool all){
    bool dirty=false;
    foreach(var pair in held.ToArray()){
      if(!all&&targets.Contains(pair.Value.image))continue;
      Process p;var h=new IntPtr(pair.Key);
      if(Identity(pair.Value,h,out p)){
        using(p){if(!IsWindowVisible(h)){ShowWindowAsync(h,pair.Value.minimized?7:pair.Value.maximized?3:4);Thread.Sleep(30);if(!IsWindowVisible(h))continue;}}
      }
      held.Remove(pair.Key);dirty=true;
    }
    if(dirty)SaveHeld();
  }
  static void Lock(HashSet<string> targets){
    Restore(targets,false);
    EnumWindows(delegate(IntPtr h,IntPtr unused){
      try{
        if(!IsWindowVisible(h))return true;
        int pid;GetWindowThreadProcessId(h,out pid);if(pid<=0||pid==Process.GetCurrentProcess().Id)return true;
        using(var p=Process.GetProcessById(pid)){
          if(p.SessionId!=session)return true;
          string image=Canon(p.MainModule.FileName);
          if(!Allowed(image)||!targets.Contains(image))return true;
          var key=h.ToInt64();Held prior;Process old;
          if(held.TryGetValue(key,out prior)){if(Identity(prior,h,out old)){old.Dispose();ShowWindowAsync(h,0);return true;}held.Remove(key);}
          var entry=new Held{hwnd=key,pid=pid,started=p.StartTime.ToUniversalTime().Ticks,image=image,maximized=IsZoomed(h),minimized=IsIconic(h)};
          held[key]=entry;
          try{SaveHeld();}catch{held.Remove(key);return true;}
          // Hide the exact selected window without touching its process, document or credentials.
          ShowWindowAsync(h,0);
        }
      }catch{}return true;
    },IntPtr.Zero);
  }
  static string lastStatus="";static long lastHeartbeat;static void Status(string state,int targets){try{long now=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();string stamp=state+":"+targets+":"+held.Count;if(lastStatus==stamp&&now-lastHeartbeat<1800)return;Write(statusFile,new {state=state,targets=targets,hidden=held.Count,heartbeat=now});lastStatus=stamp;lastHeartbeat=now;}catch{}}
  static int Main(string[] args){
    if(args.Length!=1)return 2;
    directory=Canon(args[0]);if(String.IsNullOrEmpty(directory)||!Directory.Exists(directory))return 2;
    configFile=Path.Combine(directory,"protected-apps.json");keyFile=Path.Combine(directory,"access-key.json");journalFile=Path.Combine(directory,"protected-windows-recovery.json");statusFile=Path.Combine(directory,"app-guard-status.json");
    bool acquired=false;
    using(var mutex=new Mutex(false,"Local\\CrewDeckAppGuard."+Hash(directory.ToUpperInvariant()).Substring(0,24))){
      try{try{acquired=mutex.WaitOne(0);}catch(AbandonedMutexException){acquired=true;}if(!acquired)return 0;
        try{if(File.Exists(journalFile)){var items=Json.Deserialize<Held[]>(File.ReadAllText(journalFile));foreach(var item in items)held[item.hwnd]=item;}}catch{}
        AppDomain.CurrentDomain.ProcessExit+=delegate{ending=true;try{Restore(new HashSet<string>(),true);}catch{}};
        var empty=new HashSet<string>(StringComparer.OrdinalIgnoreCase);int errors=0;
        while(!ending){
          try{
            var config=Read(configFile);var key=Read(keyFile);var targets=Targets(config);
            string owner=S(config,"ownerExe");
            if(!File.Exists(owner)||targets.Count==0||!B(key,"enabled")){
              Restore(empty,true);Status(held.Count==0?"off":"restoring",targets.Count);if(held.Count==0){SaveHeld();break;}
            }else{
              string serial=S(key,"driveSerial"); if(!serial.StartsWith(@"\\?\Volume{",StringComparison.OrdinalIgnoreCase)&&!System.Text.RegularExpressions.Regex.IsMatch(serial,"^[0-9a-fA-F-]{8,10}$")){Restore(empty,true);Status("unsupported-key",targets.Count);Thread.Sleep(750);continue;} bool present=KeyPresent(key);
              if(present)Restore(empty,true);else Lock(targets);
              Status(present?"key-connected":"key-absent",targets.Count);
            }errors=0;
          }catch{
            // Failed config read is not proof of a missing key. Restore on repeated errors.
            if(++errors>=3){try{Restore(empty,true);}catch{}Status("error",0);}
          }
          Thread.Sleep(750);
        }
      }finally{if(acquired){try{Restore(new HashSet<string>(),true);}catch{}mutex.ReleaseMutex();}}
    }return 0;
  }
 }
}
