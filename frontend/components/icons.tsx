// Hugeicons (free Stroke Rounded) behind the names the app already uses, so an
// icon can still be passed around as a component: <item.icon className="…" />.
import { HugeiconsIcon, type HugeiconsIconProps } from '@hugeicons/react'
import {
  Activity01Icon as H_Activity01Icon,
  Alert02Icon as H_Alert02Icon,
  AlertCircleIcon as H_AlertCircleIcon,
  ArrowDown01Icon as H_ArrowDown01Icon,
  ArrowLeft02Icon as H_ArrowLeft02Icon,
  ArrowRight01Icon as H_ArrowRight01Icon,
  ArrowRight02Icon as H_ArrowRight02Icon,
  ArrowUp01Icon as H_ArrowUp01Icon,
  ArrowUp02Icon as H_ArrowUp02Icon,
  ArrowUpRight01Icon as H_ArrowUpRight01Icon,
  BrainIcon as H_BrainIcon,
  Building03Icon as H_Building03Icon,
  Calendar03Icon as H_Calendar03Icon,
  Cancel01Icon as H_Cancel01Icon,
  CancelCircleIcon as H_CancelCircleIcon,
  CancelSquareIcon as H_CancelSquareIcon,
  ChartColumnIcon as H_ChartColumnIcon,
  ChartIncreaseIcon as H_ChartIncreaseIcon,
  CheckmarkCircle02Icon as H_CheckmarkCircle02Icon,
  CheckmarkSquare02Icon as H_CheckmarkSquare02Icon,
  CircleIcon as H_CircleIcon,
  Clock01Icon as H_Clock01Icon,
  ComputerIcon as H_ComputerIcon,
  ComputerScreenShareIcon as H_ComputerScreenShareIcon,
  Copy01Icon as H_Copy01Icon,
  DashboardSpeed02Icon as H_DashboardSpeed02Icon,
  DashboardSquare02Icon as H_DashboardSquare02Icon,
  Delete02Icon as H_Delete02Icon,
  DoorClosedIcon as H_DoorClosedIcon,
  DoorOpenIcon as H_DoorOpenIcon,
  Download04Icon as H_Download04Icon,
  File01Icon as H_File01Icon,
  File02Icon as H_File02Icon,
  FileUploadIcon as H_FileUploadIcon,
  FileValidationIcon as H_FileValidationIcon,
  FilterHorizontalIcon as H_FilterHorizontalIcon,
  FloppyDiskIcon as H_FloppyDiskIcon,
  Folder02Icon as H_Folder02Icon,
  GitBranchIcon as H_GitBranchIcon,
  GithubIcon as H_GithubIcon,
  Globe02Icon as H_Globe02Icon,
  HashtagIcon as H_HashtagIcon,
  Home01Icon as H_Home01Icon,
  Idea01Icon as H_Idea01Icon,
  Key01Icon as H_Key01Icon,
  Link01Icon as H_Link01Icon,
  Link04Icon as H_Link04Icon,
  LinkSquare02Icon as H_LinkSquare02Icon,
  Linkedin01Icon as H_Linkedin01Icon,
  Loading03Icon as H_Loading03Icon,
  Login03Icon as H_Login03Icon,
  Logout03Icon as H_Logout03Icon,
  Mail01Icon as H_Mail01Icon,
  Menu01Icon as H_Menu01Icon,
  Mic01Icon as H_Mic01Icon,
  MicOff01Icon as H_MicOff01Icon,
  Moon02Icon as H_Moon02Icon,
  MoreHorizontalIcon as H_MoreHorizontalIcon,
  Note01Icon as H_Note01Icon,
  Notification03Icon as H_Notification03Icon,
  PaintBoardIcon as H_PaintBoardIcon,
  PencilEdit01Icon as H_PencilEdit01Icon,
  PencilEdit02Icon as H_PencilEdit02Icon,
  PlayIcon as H_PlayIcon,
  PlusSignIcon as H_PlusSignIcon,
  QrCodeIcon as H_QrCodeIcon,
  RefreshIcon as H_RefreshIcon,
  Search01Icon as H_Search01Icon,
  SecurityBlockIcon as H_SecurityBlockIcon,
  SecurityCheckIcon as H_SecurityCheckIcon,
  SecurityWarningIcon as H_SecurityWarningIcon,
  SentIcon as H_SentIcon,
  ServerOffIcon as H_ServerOffIcon,
  ServerStack01Icon as H_ServerStack01Icon,
  Settings02Icon as H_Settings02Icon,
  Share08Icon as H_Share08Icon,
  SidebarLeft01Icon as H_SidebarLeft01Icon,
  SidebarLeftIcon as H_SidebarLeftIcon,
  SquareLock02Icon as H_SquareLock02Icon,
  Sun03Icon as H_Sun03Icon,
  Tick02Icon as H_Tick02Icon,
  TickDouble02Icon as H_TickDouble02Icon,
  Timer02Icon as H_Timer02Icon,
  Upload04Icon as H_Upload04Icon,
  UserAdd01Icon as H_UserAdd01Icon,
  UserCheck01Icon as H_UserCheck01Icon,
  UserGroupIcon as H_UserGroupIcon,
  UserIcon as H_UserIcon,
  UserMultiple02Icon as H_UserMultiple02Icon,
  UserRemove01Icon as H_UserRemove01Icon,
  Video01Icon as H_Video01Icon,
  ViewIcon as H_ViewIcon,
  ViewOffSlashIcon as H_ViewOffSlashIcon,
  VolumeHighIcon as H_VolumeHighIcon,
  Wifi01Icon as H_Wifi01Icon,
  UnfoldMoreIcon as H_UnfoldMoreIcon,
  ArrowLeft01Icon as H_ArrowLeft01Icon,
  CallEnd01Icon as H_CallEnd01Icon,
  SearchRemoveIcon as H_SearchRemoveIcon,
  InformationCircleIcon as H_InformationCircleIcon,
  CornerDownRightIcon as H_CornerDownRightIcon,
  CloudOffIcon as H_CloudOffIcon,
  Flag01Icon as H_Flag01Icon,
} from '@hugeicons/core-free-icons'

export type IconProps = Omit<HugeiconsIconProps, 'icon'>
export type IconComponent = (props: IconProps) => React.JSX.Element

// 1.75 matches Geist's stem weight at 14–16px. Decorative unless given an aria-label.
const make = (icon: HugeiconsIconProps['icon']): IconComponent =>
  function HugeIcon(props) {
    return <HugeiconsIcon icon={icon} strokeWidth={1.75} aria-hidden={!props['aria-label']} {...props} />
  }

export const Activity = make(H_Activity01Icon)
export const AlertCircle = make(H_AlertCircleIcon)
export const AlertTriangle = make(H_Alert02Icon)
export const ArrowLeft = make(H_ArrowLeft02Icon)
export const ArrowRight = make(H_ArrowRight02Icon)
export const ArrowUp = make(H_ArrowUp02Icon)
export const ArrowUpRight = make(H_ArrowUpRight01Icon)
export const BarChart3 = make(H_ChartColumnIcon)
export const Bell = make(H_Notification03Icon)
export const Brain = make(H_BrainIcon)
export const Building2 = make(H_Building03Icon)
export const Calendar = make(H_Calendar03Icon)
export const Check = make(H_Tick02Icon)
export const CheckCheck = make(H_TickDouble02Icon)
export const CheckCircle = make(H_CheckmarkCircle02Icon)
export const CheckIcon = make(H_Tick02Icon)
export const CheckSquare = make(H_CheckmarkSquare02Icon)
export const ChevronDownIcon = make(H_ArrowDown01Icon)
export const ChevronDown = ChevronDownIcon
export const ChevronLeft = make(H_ArrowLeft01Icon)
export const PhoneOff = make(H_CallEnd01Icon)
export const SearchX = make(H_SearchRemoveIcon)
export const Info = make(H_InformationCircleIcon)
export const ChevronRightIcon = make(H_ArrowRight01Icon)
export const ChevronUpIcon = make(H_ArrowUp01Icon)
export const Circle = make(H_CircleIcon)
export const CircleIcon = make(H_CircleIcon)
export const Clock = make(H_Clock01Icon)
export const Copy = make(H_Copy01Icon)
export const DoorClosed = make(H_DoorClosedIcon)
export const DoorOpen = make(H_DoorOpenIcon)
export const Download = make(H_Download04Icon)
export const Edit = make(H_PencilEdit02Icon)
export const ExternalLink = make(H_LinkSquare02Icon)
export const Eye = make(H_ViewIcon)
export const EyeOff = make(H_ViewOffSlashIcon)
export const File = make(H_File01Icon)
export const FileCheck = make(H_FileValidationIcon)
export const FileText = make(H_File02Icon)
export const FileUp = make(H_FileUploadIcon)
export const Filter = make(H_FilterHorizontalIcon)
export const FolderOpen = make(H_Folder02Icon)
export const Gauge = make(H_DashboardSpeed02Icon)
export const GitBranch = make(H_GitBranchIcon)
export const Github = make(H_GithubIcon)
export const Globe = make(H_Globe02Icon)
export const Hash = make(H_HashtagIcon)
export const Home = make(H_Home01Icon)
export const KeyRound = make(H_Key01Icon)
export const LayoutDashboard = make(H_DashboardSquare02Icon)
export const Lightbulb = make(H_Idea01Icon)
export const Link = make(H_Link01Icon)
export const Link2 = make(H_Link04Icon)
export const Linkedin = make(H_Linkedin01Icon)
export const Loader2Icon = make(H_Loading03Icon)
export const Lock = make(H_SquareLock02Icon)
export const LogIn = make(H_Login03Icon)
export const LogOut = make(H_Logout03Icon)
export const Mail = make(H_Mail01Icon)
export const Menu = make(H_Menu01Icon)
export const Mic = make(H_Mic01Icon)
export const MicOff = make(H_MicOff01Icon)
export const Monitor = make(H_ComputerIcon)
export const MonitorUp = make(H_ComputerScreenShareIcon)
export const Moon = make(H_Moon02Icon)
export const MoreHorizontal = make(H_MoreHorizontalIcon)
export const Palette = make(H_PaintBoardIcon)
export const PanelLeftClose = make(H_SidebarLeft01Icon)
export const PanelLeftOpen = make(H_SidebarLeftIcon)
export const Pencil = make(H_PencilEdit01Icon)
export const Play = make(H_PlayIcon)
export const Plus = make(H_PlusSignIcon)
export const QrCode = make(H_QrCodeIcon)
export const RefreshCw = make(H_RefreshIcon)
export const Save = make(H_FloppyDiskIcon)
export const ScrollText = make(H_Note01Icon)
export const Search = make(H_Search01Icon)
export const Send = make(H_SentIcon)
export const Server = make(H_ServerStack01Icon)
export const ServerCrash = make(H_ServerOffIcon)
export const Settings = make(H_Settings02Icon)
export const Share2 = make(H_Share08Icon)
export const ShieldAlert = make(H_SecurityWarningIcon)
export const ShieldCheck = make(H_SecurityCheckIcon)
export const ShieldX = make(H_SecurityBlockIcon)
export const Sun = make(H_Sun03Icon)
export const Timer = make(H_Timer02Icon)
export const Trash2 = make(H_Delete02Icon)
export const TrendingUp = make(H_ChartIncreaseIcon)
export const Upload = make(H_Upload04Icon)
export const User = make(H_UserIcon)
export const UserCheck = make(H_UserCheck01Icon)
export const UserMinus = make(H_UserRemove01Icon)
export const UserPlus = make(H_UserAdd01Icon)
export const Users = make(H_UserGroupIcon)
export const UsersRound = make(H_UserMultiple02Icon)
export const Video = make(H_Video01Icon)
export const Volume2 = make(H_VolumeHighIcon)
export const Wifi = make(H_Wifi01Icon)
export const ChevronsUpDown = make(H_UnfoldMoreIcon)
export const CloudOff = make(H_CloudOffIcon)
export const CornerDownRight = make(H_CornerDownRightIcon)
export const Flag = make(H_Flag01Icon)
export const X = make(H_Cancel01Icon)
export const XCircle = make(H_CancelCircleIcon)
export const XIcon = make(H_Cancel01Icon)
export const XSquare = make(H_CancelSquareIcon)
