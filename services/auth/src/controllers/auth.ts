import User from "../model/User.js";
import jwt from "jsonwebtoken";
import TryCatch from "../middlewares/trycatch.js";
import { AuthenticatedRequest } from "../middlewares/isAuth.js";
import { GOOGLE_CLIENT_ID, oauth2client } from "../config/googleConfig.js";
import axios from "axios";
import { isAdminEmail } from "../config/admin.js";

export const loginUser = TryCatch(async (req, res) => {

    const { code, idToken } = (req.body ?? {}) as { code?: unknown; idToken?: unknown };
    let email: string;
    let name: string;
    let picture: string | undefined;

    if (typeof idToken === "string" && idToken.length > 0) {
        const ticket = await oauth2client.verifyIdToken({
            idToken,
            audience: GOOGLE_CLIENT_ID,
        });
        const payload = ticket.getPayload();
        if (!payload?.email || payload.email_verified !== true) {
            res.status(401).json({ message: "Google account email is not verified." });
            return;
        }
        email = payload.email;
        name = payload.name || payload.given_name || payload.email;
        picture = payload.picture;
    } else if (typeof code === "string" && code.length > 0) {
        const googleRes = await oauth2client.getToken(code);
        oauth2client.setCredentials(googleRes.tokens);

        const userRes = await axios.get("https://www.googleapis.com/oauth2/v1/userinfo", {
            params: {
                alt: "json",
                access_token: googleRes.tokens.access_token,
            },
        });
        ({ email, name, picture } = userRes.data);
    } else {
        res.status(400).json({ message: "A Google authorization code or ID token is required." });
        return;
    }

    if (!email || !name) {
        res.status(401).json({ message: "Google did not return a valid user profile." });
        return;
    }
    let user = await User.findOne({ email });
    if(!user){
        user = await User.create({
            email,
            name,
            ...(picture ? { image: picture } : {}),
        });
    }
    const shouldBeAdmin = isAdminEmail(email);
    if (shouldBeAdmin && user.role !== "admin") {
        user.role = "admin";
        await user.save();
    } else if (!shouldBeAdmin && user.role === "admin") {
        user.role = "customer";
        await user.save();
    }
    const token = jwt.sign({user}, process.env.JWT_SECRET as string, {
        expiresIn: "15d",
    });
    res.status(200).json({
        message: "User logged in successfully",
        token,
        user
    });
})


const allowedRoles = ["customer", "rider", "merchant", "admin"];
type Role = (typeof allowedRoles)[number];

export const addUserRole = TryCatch(async (req: AuthenticatedRequest, res) => {

    if(!req.user?._id){
        res.status(401).json({ message: "Unauthorized"});
        return;
    }

    const { role} = req.body as { role: Role };

    if(!allowedRoles.includes(role)){
        res.status(400).json({ message: "Invalid role"});
        return;
    }
    if (role === "admin" && !isAdminEmail(req.user.email)) {
        res.status(403).json({ message: "Admin access is restricted" });
        return;
    }

    const user = await User.findByIdAndUpdate(req.user._id, { role }, { new: true });

    if(!user){
        res.status(404).json({ message: "User not found"});
        return;
    }

    const token = jwt.sign({user}, process.env.JWT_SECRET as string, {
        expiresIn: "15d",
    });

    res.status(200).json({
        message: "User role updated successfully",
        token,
        user,
    });

})



export const myProfile = TryCatch(async (req: AuthenticatedRequest, res) => {

    const user = req.user;
    res.json(user);

});
