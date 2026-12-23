import {useEffect,useRef} from "react";
import {supabase} from "../lib/supabase";
import {mountSales} from "../lib/sales-view.mjs";
import "./CaptainSalesDashboard.css";
export default function CaptainSalesDashboard(){
  const target=useRef(null);
  useEffect(()=>mountSales(target.current,supabase),[]);
  return <div ref={target}/>;
}
