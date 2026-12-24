import axios from "axios";
import { useState } from "react";
import { businessService } from "../config";
import toast from "react-hot-toast";
import { BiUpload } from "react-icons/bi";
import { compressImageForUpload } from "../utils/compressImage";

const AddServiceList = ({ onServiceAdded }: { onServiceAdded: () => void }) => {
    const [name, setName] = useState("");
    const [description, setDescription] = useState("");
    const [price, setPrice] = useState("");
    const [image, setImage] = useState<File | null>(null);
    const [loading, setLoading] = useState(false);

    const resetForm = () => {
        setName("");
        setDescription("");
        setImage(null);
        setPrice("");
    };

    const handleSubmit = async () => {

        if (!name || !price || !image) {
            alert("Name price and image are required");
            return;
        }

        try {
            setLoading(true);
            const compressedImage = await compressImageForUpload(image);
            if (compressedImage.size > 5 * 1024 * 1024) {
                throw new Error("Compressed image must be 5 MB or smaller.");
            }
            const formData = new FormData();
            formData.append("name", name);
            formData.append("description", description);
            formData.append("price", price);
            formData.append("file", compressedImage);
            await axios.post(`${businessService}/api/service/new`, formData, {
                headers: {
                    Authorization: `Bearer ${localStorage.getItem("token")}`,
                }
            })
            toast.success("service added successfully");
            resetForm();
            onServiceAdded();
        } catch (error) {
            console.error("Could not add merchant service:", error);
            const message = axios.isAxiosError<{ message?: string }>(error)
                ? error.response?.data?.message
                : error instanceof Error ? error.message : undefined;
            toast.error(typeof message === "string" ? message : "Could not add service. Please try again.");
        } finally {
            setLoading(false);
        }
    }

    return (
        <div className="max-w-md space-y-4 m-auto">
            <h2 className="text-lg font-semibold">Add Service List</h2>
            <input type="text" placeholder="Service name" value={name} onChange={e => setName(e.target.value)} className="w-full rounded-lg border px-4 py-2 text-sm outline-none" />
            <textarea placeholder="Service description" value={description} onChange={e => setDescription(e.target.value)} className="w-full rounded-lg border px-4 py-2 text-sm outline-none" />
            <input type="number" placeholder="Service price ₹" value={price} onChange={e => setPrice(e.target.value)} className="w-full rounded-lg border px-4 py-2 text-sm outline-none" />
            <label className="flex cursor-pointer items-center gap-3 rounded-lg border p-4 text-sm text-gray-600 hover:bg-gray-50">
                <BiUpload className="h-5 w-5 text-red-500" />
                {image ? image.name : "Upload restaurant image"}
                <input
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={(e) => setImage(e.target.files?.[0] || null)}
                />
            </label>
            <button disabled={loading} onClick={handleSubmit} className="w-full rounded-lg text-white text-sm py-3 font-semibold transition bg-red-500 cursor-pointer">{loading ? "Adding..." : "Add Service"}</button>
        </div>
    )
}

export default AddServiceList